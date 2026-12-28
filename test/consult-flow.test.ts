import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { admin, app, Client, customer, elevate, expert, one, openCheck, pool, published, q, reporting } from './helpers.ts'
import { CONSULT_TERMS } from '../shared/check.ts'
const { runCheckJobs } = await import('../server/check/jobs.ts')

after(async () => { await app.close(); await pool.end() })
const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
let adm: Client, e: Awaited<ReturnType<typeof expert>>, bank: string, insurer: string
const turn = (on: boolean) => q(`UPDATE settings SET value=$1 WHERE key='check_consult_open'`, [JSON.stringify(on)])
const ASK = { kind: 'loan', call_time: 'Sau 18h', note: 'Vay 300 triệu', agree: true, version: CONSULT_TERMS }
const row = async (id: string) => (await one('SELECT * FROM check_consults WHERE id=$1', [id]))!
const act = (id: string, body: any) => adm.post(`/admin/check/consults/${id}`, body)
const todo = () => adm.ok('GET', '/admin/check/todo')
async function asked(over: any = {}) {
  const x = await published(adm, e)
  return { ...x, consult: (await x.c.ok('POST', `/check/bookings/${x.id}/consult`, { ...ASK, ...over })).id as string }
}
const yes = (partner_id: string, over: any = {}) => ({ answer: 'yes', partner_id, share_report: false, version: CONSULT_TERMS, ...over })
before(async () => {
  adm = await admin(); await elevate(adm); await openCheck(); e = await expert(adm); await turn(true)
  bank = (await adm.ok('POST', '/admin/check/partners', { name: 'Ngân hàng Mẫu', kinds: ['loan'], active: true })).id
  insurer = (await adm.ok('POST', '/admin/check/partners', { name: 'Bảo hiểm Mẫu', kinds: ['insurance'], active: true })).id
})

describe('신청', () => {
  it('처음에는 꺼져 있고, 끄면 새 신청만 막는다', async () => {
    assert.equal((await one(`SELECT 1 AS x FROM settings WHERE key='check_consult_open'`))!.x, 1)
    const x = await asked(); await turn(false)
    err(await x.c.post(`/check/bookings/${x.id}/consult`, { ...ASK, kind: 'insurance' }), 409, 'consult_closed')
    const b = await x.c.ok('GET', `/check/bookings/${x.id}`)
    assert.equal(b.consult_open, false); assert.equal(b.consults.length, 1)
    await x.c.ok('POST', `/check/consults/${x.consult}/cancel`); await turn(true)
  })
  it('동의하지 않거나 옛 문구에 동의하면 받지 않는다', async () => {
    const x = await published(adm, e), at = `/check/bookings/${x.id}/consult`
    err(await x.c.post(at, { ...ASK, agree: false }), 400, 'invalid_input')
    err(await x.c.post(at, { ...ASK, agree: undefined }), 400, 'invalid_input')
    err(await x.c.post(at, { ...ASK, version: 'old' }), 409, 'terms_changed')
    const { id } = await x.c.ok('POST', at, ASK), r = await row(id)
    assert.deepEqual([r.status, r.consent_version, r.kind, !!r.consented_at], ['received', CONSULT_TERMS, 'loan', true])
  })
  it('자기 예약에, 리포트를 받은 뒤, 종류마다 하나씩만', async () => {
    const x = await asked(), at = `/check/bookings/${x.id}/consult`
    err(await x.c.post(at, ASK), 409, 'duplicate')
    assert.equal((await x.c.post(at, { ...ASK, kind: 'insurance' })).status, 200)
    err(await (await customer()).post(at, ASK), 404, 'not_found')
    const early = await reporting(adm, e)
    err(await early.c.post(`/check/bookings/${early.id}/consult`, ASK), 409, 'invalid_transition')
    await x.c.ok('POST', `/check/consults/${x.consult}/cancel`)
    assert.equal((await x.c.post(at, ASK)).status, 200) // 취소한 뒤에는 다시 신청할 수 있다
  })
  it('전문가에게는 보이지 않는다', async () => {
    const x = await asked()
    assert.ok(!(await e.get(`/check/pro/bookings/${x.id}`)).text.includes('300 triệu'))
    err(await e.get(`/admin/check/consults/${x.consult}`), 403, 'forbidden')
  })
})

describe('제휴사에 전달', () => {
  it('고객이 회사 이름을 보고 동의해야 전달할 수 있다', async () => {
    const x = await asked()
    err(await act(x.consult, { action: 'forwarded' }), 409, 'partner_consent_needed')
    err(await act(x.consult, { action: 'ask_partner', partner_id: insurer }), 400, 'invalid_input')
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'ask_partner', partner_id: bank })
    assert.equal((await one(`SELECT count(*) n FROM notifications WHERE type='check_consult_partner' AND link=$1`, [`/bookings/${x.id}`]))!.n, 1)
    err(await act(x.consult, { action: 'forwarded' }), 409, 'partner_consent_needed')
    const seen = (await x.c.ok('GET', `/check/bookings/${x.id}`)).consults[0]
    assert.deepEqual([seen.partner_name, seen.partner_answer], ['Ngân hàng Mẫu', null])
    assert.ok(!('admin_note' in seen))
    const at = `/check/consults/${x.consult}/partner`
    err(await x.c.post(at, yes(insurer)), 409, 'terms_changed')
    err(await x.c.post(at, yes(bank, { version: 'old' })), 409, 'terms_changed')
    err(await (await customer()).post(at, yes(bank)), 404, 'not_found')
    const before = (await todo()).consults
    await x.c.ok('POST', at, yes(bank, { share_report: true }))
    assert.equal((await todo()).consults, before) // 접수 상태이므로 이미 할 일에 있다
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'forwarded' })
    const r = await row(x.consult)
    assert.deepEqual([r.status, r.share_report, r.partner_consent_version, !!r.forwarded_at], ['forwarded', true, CONSULT_TERMS, true])
    assert.equal((await todo()).consults, before - 1)
    err(await act(x.consult, { action: 'ask_partner', partner_id: bank }), 409, 'invalid_transition')
  })
  it('거절하면 전달하지 못하고, 다른 회사를 물으면 답을 새로 받는다', async () => {
    const x = await asked(), other = (await adm.ok('POST', '/admin/check/partners', { name: 'Ngân hàng Hai', kinds: ['loan', 'insurance'], active: true })).id
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'ask_partner', partner_id: bank })
    await x.c.ok('POST', `/check/consults/${x.consult}/partner`, { ...yes(bank), answer: 'no' })
    err(await act(x.consult, { action: 'forwarded' }), 409, 'partner_consent_needed')
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'ask_partner', partner_id: other })
    assert.equal((await row(x.consult)).partner_answer, null)
    await x.c.ok('POST', `/check/consults/${x.consult}/partner`, yes(other))
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'ask_partner', partner_id: bank })
    err(await act(x.consult, { action: 'forwarded' }), 409, 'partner_consent_needed')
    await adm.ok('PUT', `/admin/check/partners/${other}`, { name: 'Ngân hàng Hai', kinds: ['loan'], active: false })
    err(await act(x.consult, { action: 'ask_partner', partner_id: other }), 400, 'invalid_input')
  })
  it('전달한 뒤 취소하면 제휴사에 알릴 때까지 할 일에 남는다', async () => {
    const x = await asked()
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'ask_partner', partner_id: bank })
    await x.c.ok('POST', `/check/consults/${x.consult}/partner`, yes(bank))
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'forwarded' })
    const before = (await todo()).consults_withdrawn
    await x.c.ok('POST', `/check/consults/${x.consult}/cancel`)
    assert.equal((await todo()).consults_withdrawn, before + 1)
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'told' })
    assert.equal((await todo()).consults_withdrawn, before)
    err(await act(x.consult, { action: 'contacted' }), 409, 'invalid_transition')
    err(await x.c.post(`/check/consults/${x.consult}/cancel`), 409, 'invalid_transition')
  })
})

describe('전달과 취소가 엇갈릴 때', () => {
  const agreed = async () => {
    const x = await asked()
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'ask_partner', partner_id: bank })
    await x.c.ok('POST', `/check/consults/${x.consult}/partner`, yes(bank))
    return x
  }
  it('보낸 뒤 기록하기 전에 취소해도 전달을 적을 수 있고 할 일에 나온다', async () => {
    const x = await agreed(), before = (await todo()).consults_withdrawn
    await x.c.ok('POST', `/check/consults/${x.consult}/cancel`)
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'forwarded' })
    const r = await row(x.consult); assert.deepEqual([r.status, !!r.forwarded_at], ['cancelled', true])
    assert.equal((await todo()).consults_withdrawn, before + 1)
    const y = await asked(); await y.c.ok('POST', `/check/consults/${y.consult}/cancel`)
    err(await act(y.consult, { action: 'forwarded' }), 409, 'partner_consent_needed')
  })
  it('전달하고 끝낸 상담도 고객이 취소할 수 있다', async () => {
    const x = await agreed(), z = await asked()
    for (const action of ['forwarded', 'closed']) await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action })
    const before = (await todo()).consults_withdrawn
    await x.c.ok('POST', `/check/consults/${x.consult}/cancel`)
    assert.equal((await todo()).consults_withdrawn, before + 1)
    await adm.ok('POST', `/admin/check/consults/${z.consult}`, { action: 'closed' })
    err(await z.c.post(`/check/consults/${z.consult}/cancel`), 409, 'invalid_transition')
  })
  it('탈퇴해도 제휴사에 알릴 때까지는 누구인지 알 수 있다', async () => {
    for (const last of ['forwarded', 'closed']) {
      const x = await agreed(), u = (await one('SELECT name,phone FROM users WHERE id=(SELECT user_id FROM check_consults WHERE id=$1)', [x.consult]))!, before = (await todo()).consults_withdrawn
      await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'forwarded' })
      if (last === 'closed') await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'closed' })
      await x.c.ok('DELETE', '/me')
      assert.equal((await todo()).consults_withdrawn, before + 1)
      const d = await adm.ok('GET', `/admin/check/consults/${x.consult}`)
      assert.deepEqual([d.customer, d.phone], [u.name, u.phone])
      await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'told' })
      const r = await row(x.consult); assert.deepEqual([r.left_name, r.left_phone], [null, null])
    }
    const y = await agreed(); await y.c.ok('DELETE', '/me')
    await q(`UPDATE check_consults SET ended_at=now()-interval '91 days' WHERE id=$1`, [y.consult]); await runCheckJobs()
    assert.equal((await row(y.consult)).left_name, null)
    const n = await asked(); await n.c.ok('DELETE', '/me'); assert.equal((await row(n.consult)).left_name, null)
  })
  it('고객이 제휴사를 거절하면 관리자 할 일로 돌아온다', async () => {
    const x = await asked()
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'contacted' })
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'ask_partner', partner_id: bank })
    const before = (await todo()).consults
    await x.c.ok('POST', `/check/consults/${x.consult}/partner`, { ...yes(bank), answer: 'no' })
    assert.equal((await todo()).consults, before + 1)
    assert.ok((await adm.ok('GET', '/admin/check/consults?status=todo')).some((r: any) => r.id === x.consult))
  })
})

describe('관리와 삭제', () => {
  it('목록에는 연락처를 숨기고, 열어 본 기록을 남긴다', async () => {
    const x = await asked(), phone = (await one('SELECT phone FROM users WHERE id=(SELECT user_id FROM check_consults WHERE id=$1)', [x.consult]))!.phone
    const list = await adm.get('/admin/check/consults?status=received')
    assert.ok(list.json.some((r: any) => r.id === x.consult) && !list.text.includes(phone) && !list.text.includes('300 triệu'))
    const d = await adm.ok('GET', `/admin/check/consults/${x.consult}`)
    assert.deepEqual([d.phone, d.note], [phone, 'Vay 300 triệu'])
    assert.ok(await one(`SELECT 1 FROM audit_logs WHERE action='pii.read_consult' AND target=$1`, [x.consult]))
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'contacted', admin_note: 'Đã gọi' })
    assert.deepEqual([(await row(x.consult)).status, (await row(x.consult)).admin_note], ['contacted', 'Đã gọi'])
    await adm.ok('POST', `/admin/check/consults/${x.consult}`, { action: 'closed' })
    assert.ok((await row(x.consult)).ended_at)
    err(await x.c.get('/admin/check/consults'), 403, 'forbidden')
  })
  it('끝나고 90일이 지나면 메모와 연락 내용을 지운다', async () => {
    const [a, b] = [await asked(), await asked()]
    await a.c.ok('POST', `/check/consults/${a.consult}/cancel`)
    await adm.ok('POST', `/admin/check/consults/${b.consult}`, { action: 'closed', admin_note: 'Xong' })
    await q(`UPDATE check_consults SET ended_at=now()-interval '89 days' WHERE id=$1`, [b.consult]); await runCheckJobs()
    assert.equal((await row(b.consult)).admin_note, 'Xong')
    await q(`UPDATE check_consults SET ended_at=now()-interval '91 days' WHERE id=ANY($1)`, [[a.consult, b.consult]]); await runCheckJobs()
    for (const id of [a.consult, b.consult]) { const r = await row(id); assert.deepEqual([r.note, r.call_time, r.admin_note, !!r.purged_at], ['', '', '', true]) }
  })
  it('탈퇴하면 신청을 취소하고 바로 지운다', async () => {
    const x = await asked()
    await x.c.ok('DELETE', '/me')
    const r = await row(x.consult)
    assert.deepEqual([r.status, r.note, r.call_time, !!r.purged_at], ['cancelled', '', '', true])
  })
})
