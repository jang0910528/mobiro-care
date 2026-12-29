import assert from 'node:assert/strict'
import { after, before, describe, it } from 'node:test'
import { once } from 'node:events'
import { createServer } from 'node:http'
import sharp from 'sharp'
import { admin, app, car, cfg, Client, customer, elevate, key, oil, one, pool, q, shop, tomorrow } from './helpers.ts'
import { runJobs } from '../server/customer.ts'

const err = (r: any, status: number, code: string) => assert.deepEqual([r.status, r.json?.error], [status, code])
let sa: Client, garage: any, product: string
before(async () => {
  sa = await admin()
  garage = await shop(sa)
  product = (await garage.ok('POST', '/partner/products', oil)).id
})
after(async () => { await app.close(); await pool.end() })

async function withCar() {
  const c = await customer()
  const v = await c.ok('POST', '/vehicles', car)
  return Object.assign(c, { v: v.id as string })
}
const book = (c: any, time: string, over: any = {}) => c.post('/bookings', { product_id: product, vehicle_id: c.v, options: [], date: tomorrow(), time, expected_total: 1_000_000, key: key(), ...over })
async function toRepair(c: any, g: any, id: string) {
  const code = (await c.get('/bookings/' + id)).json.booking.checkin_code
  if ((await g.get('/partner/bookings/' + id)).json.booking.status === 'requested') await g.ok('POST', `/partner/bookings/${id}/move`, { to: 'confirmed' })
  await g.ok('POST', `/partner/bookings/${id}/checkin`, { code })
  await g.ok('POST', `/partner/bookings/${id}/move`, { to: 'inspecting' })
}

describe('회원·인증', () => {
  it('OTP 재요청 제한과 오답 5회 차단', async () => {
    const c = new Client()
    const phone = '0912345678'
    const { devCode } = await c.ok('POST', '/auth/otp/request', { phone })
    err(await c.post('/auth/otp/request', { phone }), 429, 'too_many_requests')
    const wrong = devCode === '000000' ? '111111' : '000000'
    for (let i = 0; i < 5; i++) err(await c.post('/auth/otp/verify', { phone, code: wrong }), 400, 'otp_wrong')
    err(await c.post('/auth/otp/verify', { phone, code: devCode }), 400, 'otp_wrong')
  })
  it('가입권은 한 번만 쓸 수 있고 필수 동의 없이는 가입 불가', async () => {
    const c = new Client()
    const phone = '0912345679'
    const { devCode } = await c.ok('POST', '/auth/otp/request', { phone })
    const { signupTicket: ticket } = await c.ok('POST', '/auth/otp/verify', { phone, code: devCode })
    const b = { ticket, name: 'An', lang: 'vi', terms: true, privacy: true, marketing: true }
    assert.equal((await c.post('/auth/signup', { ...b, privacy: false })).status, 400)
    await c.ok('POST', '/auth/signup', b)
    err(await c.post('/auth/signup', b), 400, 'ticket_expired')
    assert.equal((await q('SELECT 1 FROM consents k JOIN users u ON u.id=k.user_id WHERE u.phone=$1', ['+84912345679'])).length, 3)
  })
  it('비밀번호 반복 실패 제한, 다른 출처의 변경 요청 거부', async () => {
    const c = new Client()
    for (let i = 0; i < 8; i++) err(await c.post('/auth/login', { email: 'x@y.com', password: 'nope' }), 400, 'login_wrong')
    err(await c.post('/auth/login', { email: 'x@y.com', password: 'nope' }), 429, 'too_many_requests')
    err(await c.call('POST', '/auth/logout', {}, { origin: 'https://evil.example' }), 403, 'bad_origin')
  })
  it('언어 변경, 로그아웃 후 세션 폐기, 탈퇴 시 개인정보 삭제', async () => {
    const c = await withCar()
    await c.ok('PATCH', '/me', { lang: 'ko' })
    assert.equal((await c.get('/me')).json.user.lang, 'ko')
    const old = c.cookie
    await c.ok('DELETE', '/me')
    c.cookie = old
    assert.equal((await c.get('/me')).json.user, null)
    assert.equal(await one('SELECT 1 FROM users WHERE phone=$1', ['+84' + c.phone.slice(1)]), undefined)
  })
  it('기존 MOBIRO 연동은 설정 전까지 비활성', async () => err(await new Client().post('/auth/mobiro', { code: 'x'.repeat(20) }), 503, 'integration_disabled'))
  it('MOBIRO 코드로 로그인: 인증된 같은 번호만 연결하고 회원이 아니면 가입을 안내한다', async () => {
    const c = await customer('Lê An'), who: any = { userId: 'm-1', name: 'Lê An', phone: c.phone, phoneVerified: false }
    const srv = createServer((_q, r) => r.setHeader('content-type', 'application/json').end(JSON.stringify(who))).listen(0); await once(srv, 'listening')
    Object.assign(cfg, { ssoUrl: `http://127.0.0.1:${(srv.address() as any).port}`, ssoSecret: 's' })
    try {
      const go = async () => { const x = new Client(); return { x, r: await x.post('/auth/mobiro', { code: 'x'.repeat(20) }) } }
      err((await go()).r, 409, 'signup_required')
      who.phoneVerified = true; const a = await go(); assert.equal(a.r.status, 200); assert.equal((await a.x.get('/me')).json.user.name, 'Lê An')
      Object.assign(who, { phone: '', phoneVerified: false }); assert.equal((await go()).r.status, 200, '한 번 연결하면 번호 없이도 로그인')
      Object.assign(who, { userId: 'm-2', phone: c.phone, phoneVerified: true }); err((await go()).r, 409, 'signup_required')
    } finally { Object.assign(cfg, { ssoUrl: '', ssoSecret: '' }); srv.close() }
  })
})

describe('차량·입점·검색', () => {
  it('여러 차량과 대표 차량, 다른 회원 차량 접근 차단', async () => {
    const c = await withCar()
    const v2 = await c.ok('POST', '/vehicles', { ...car, plate: '59A-999.99' })
    await c.ok('POST', `/vehicles/${v2.id}/primary`)
    const list = (await c.get('/vehicles')).json
    assert.deepEqual(list.map((v: any) => v.is_primary), [true, false])
    assert.equal(list[0].id, v2.id)
    err(await (await customer()).get(`/vehicles/${v2.id}/records`), 404, 'vehicle_not_found')
  })
  it('승인 전 업체는 검색에 나오지 않고, 보완 요청 후 재신청 가능', async () => {
    const c = await customer()
    const b = { name: 'Gara Ẩn Danh', biz_no: '031', representative: 'A', contact_name: 'A', phone: '02838222222', address: '1 Lê Lợi, Quận 1', region_id: 1, lat: 10.77, lng: 106.7 }
    const { id } = await c.ok('POST', '/partner/apply', b)
    const find = async () => (await c.get('/shops?q=' + encodeURIComponent('Ẩn Danh'))).json.shops.length
    assert.equal(await find(), 0)
    err(await c.get('/shops/' + id), 404, 'not_found')
    err(await sa.post(`/admin/shops/${id}`, { status: 'needs_info' }), 400, 'reason_required')
    await sa.ok('POST', `/admin/shops/${id}`, { status: 'needs_info', note: '사업자등록증 필요' })
    await c.ok('POST', '/partner/apply', b)
    await sa.ok('POST', `/admin/shops/${id}`, { status: 'approved' })
    assert.equal(await find(), 1)
  })
  it('지역·카테고리·가격 필터', async () => {
    const c = new Client()
    const ids = async (qs: string) => (await c.get('/shops?' + qs)).json.shops.map((s: any) => s.id)
    assert.ok((await ids('region=5&category=1')).includes(garage.id))
    assert.ok(!(await ids('region=1&category=1')).includes(garage.id))
    assert.ok(!(await ids('category=1&max=500000')).includes(garage.id))
    assert.ok((await ids('category=1&max=1000000&sort=price')).includes(garage.id))
  })
})

describe('즉시 예약', () => {
  it('같은 시간 동시 예약은 정원만큼만 성공', async () => {
    const cs = await Promise.all(Array.from({ length: 6 }, withCar))
    const rs = await Promise.all(cs.map((c) => book(c, '09:00')))
    assert.equal(rs.filter((r) => r.status === 200).length, 1)
    for (const r of rs.filter((r) => r.status !== 200)) err(r, 409, 'slot_unavailable')
  })
  it('같은 요청을 동시에 두 번 보내도 예약은 하나', async () => {
    const c = await withCar()
    const k = key()
    const rs = await Promise.all([book(c, '10:00', { key: k }), book(c, '10:00', { key: k })])
    const again = await book(c, '10:00', { key: k })
    assert.equal(again.status, 200)
    assert.equal((await c.get('/bookings')).json.length, 1)
    assert.ok(rs.some((r) => r.status === 200))
  })
  it('화면 금액과 서버 금액이 다르면 예약하지 않음', async () => {
    const c = await withCar()
    err(await book(c, '11:00', { expected_total: 1 }), 409, 'price_changed')
    err(await book(c, '11:00', { options: [0] }), 409, 'price_changed')
  })
  it('고객 취소 시 자리가 다시 열리고, 미방문은 시간 전 처리 불가', async () => {
    const c = await withCar()
    const { id } = (await book(c, '12:00')).json
    await garage.ok('POST', `/partner/bookings/${id}/move`, { to: 'confirmed' })
    err(await garage.post(`/partner/bookings/${id}/move`, { to: 'no_show' }), 409, 'too_early')
    await c.ok('POST', `/bookings/${id}/cancel`, { reason: 'bận' })
    assert.equal((await book(await withCar(), '12:00')).status, 200)
    await q(`UPDATE bookings SET status='confirmed', slot_start=now()-interval '4 hours' WHERE id=$1`, [id])
    await garage.ok('POST', `/partner/bookings/${id}/move`, { to: 'no_show' })
  })
})

describe('정비 → 결제 → 수수료', () => {
  it('승인 없는 추가 비용은 결제에 반영되지 않고, 수수료가 정확히 계산됨', async () => {
    const c = await withCar()
    const { id } = (await book(c, '13:00', { options: [0], expected_total: 1_200_000 })).json
    err(await garage.post(`/partner/bookings/${id}/checkin`, { code: '000000' }), 400, 'checkin_wrong')
    await garage.ok('POST', `/partner/bookings/${id}/move`, { to: 'confirmed' })
    const detail = (await garage.get('/partner/bookings/' + id)).json
    assert.equal(detail.booking.checkin_code, undefined, '확인번호는 업체에 노출되지 않는다')
    await toRepair(c, garage, id)
    await garage.ok('POST', `/partner/bookings/${id}/extras`, { description: 'Má phanh mòn', parts: 500_000, labor: 100_000 })
    err(await garage.post(`/partner/bookings/${id}/move`, { to: 'completed' }), 409, 'invalid_transition')
    let e = (await c.get('/bookings/' + id)).json.extras[0]
    await c.ok('POST', `/bookings/${id}/extras/${e.id}`, { approve: false })
    await garage.ok('POST', `/partner/bookings/${id}/extras`, { description: 'Lọc gió', parts: 200_000, labor: 0 })
    e = (await c.get('/bookings/' + id)).json.extras[1]
    await c.ok('POST', `/bookings/${id}/extras/${e.id}`, { approve: true })
    err(await c.post(`/bookings/${id}/extras/${e.id}`, { approve: true }), 404, 'already_decided')
    await garage.ok('POST', `/partner/bookings/${id}/move`, { to: 'completed' })
    err(await garage.post(`/partner/bookings/${id}/payment`, { amount: 1_400_001, method: 'cash' }), 409, 'over_approved')

    // 확정 이후 정책을 바꿔도 이 거래는 8%
    await elevate(sa)
    await sa.ok('POST', '/admin/policies', { rate: 10, note: 'test' })
    await garage.ok('POST', `/partner/bookings/${id}/payment`, { amount: 1_300_000, discount: 100_000, method: 'cash' })
    err(await garage.post(`/partner/bookings/${id}/payment`, { amount: 1, method: 'cash' }), 409, 'invalid_transition')
    assert.equal((await one('SELECT count(*) n FROM commissions WHERE booking_id=$1', [id]))!.n, 0, '고객 확인 전에는 수수료 미발생')
    err(await c.post(`/bookings/${id}/review`, { price: 5, quality: 5, kindness: 5, punctual: 5, clean: 5, overall: 5 }), 409, 'review_not_allowed')
    await Promise.all([1, 2, 3].map(() => c.ok('POST', `/bookings/${id}/confirm-payment`)))
    const cm = await q('SELECT base,rate,amount,status FROM commissions WHERE booking_id=$1', [id])
    assert.deepEqual(cm, [{ base: 1_300_000, rate: 8, amount: 104_000, status: 'due' }])

    // 후기 1회, 정비 이력 자동 기록
    const r = { price: 5, quality: 4, kindness: 5, punctual: 5, clean: 4, overall: 5, body: 'Tốt' }
    await c.ok('POST', `/bookings/${id}/review`, r)
    err(await c.post(`/bookings/${id}/review`, r), 409, 'duplicate')
    assert.equal((await c.get(`/vehicles/${c.v}/records`)).json.total, 1_300_000)
    assert.equal((await c.get('/vehicles')).json[0].next[0].next_km, 47_000)

    // 정산서와 납부 처리
    const st = (await garage.get('/partner/settlement')).json
    assert.equal(st.rows.find((x: any) => x.code)?.shop_net, 1_196_000)
    assert.match((await garage.get('/partner/settlement.csv')).text, /104000/)
    const cid = (await one('SELECT id FROM commissions WHERE booking_id=$1', [id]))!.id
    await sa.ok('POST', `/admin/commissions/${cid}`, { action: 'paid' })
    err(await sa.post(`/admin/commissions/${cid}`, { action: 'paid' }), 409, 'invalid_transition')
  })
  it('업체·카테고리·금액 구간별 정책 우선순위', async () => {
    const g = await shop(sa)
    await elevate(sa)
    await sa.ok('POST', '/admin/policies', { shop_id: g.id, min_amount: 5_000_000, rate: 5 })
    const { pickTier, resolveTiers } = await import('../server/bookings.ts')
    const oilT = await resolveTiers(pool, 'VN', g.id, 1), wash = await resolveTiers(pool, 'VN', g.id, 9)
    assert.equal(pickTier(oilT, 6_000_000).rate, 5)
    assert.equal(pickTier(oilT, 1_000_000).rate, 10, '구간 미달이면 기본 정책')
    assert.equal(pickTier(wash, 1_000_000).rate, 12, '카테고리 정책')
  })
  it('고객이 확인하지 않아도 72시간 뒤 자동 완료되어 수수료가 발생', async () => {
    const c = await withCar()
    const { id } = (await book(c, '14:00')).json
    await toRepair(c, garage, id)
    await garage.ok('POST', `/partner/bookings/${id}/move`, { to: 'in_repair' })
    await garage.ok('POST', `/partner/bookings/${id}/move`, { to: 'completed' })
    await garage.ok('POST', `/partner/bookings/${id}/payment`, { amount: 1_000_000, method: 'transfer' })
    await runJobs()
    assert.equal((await c.get('/bookings/' + id)).json.booking.status, 'paid')
    await q(`UPDATE bookings SET paid_at=now()-interval '73 hours' WHERE id=$1`, [id])
    await Promise.all([runJobs(), runJobs()])
    assert.equal((await c.get('/bookings/' + id)).json.booking.status, 'closed')
    assert.equal((await one('SELECT amount FROM commissions WHERE booking_id=$1', [id]))!.amount, 100_000)

    // 완료 후 분쟁 → 관리자가 금액을 조정해 해결하면 수수료도 다시 계산
    await c.ok('POST', `/bookings/${id}/dispute`, { reason: 'Số tiền không đúng' })
    assert.equal((await one('SELECT status FROM commissions WHERE booking_id=$1', [id]))!.status, 'disputed')
    await elevate(sa)
    await sa.ok('POST', `/admin/bookings/${id}/resolve`, { to: 'closed', amount: 800_000, note: '영수증 확인' })
    assert.deepEqual(await one('SELECT amount,status FROM commissions WHERE booking_id=$1', [id]), { amount: 80_000, status: 'due' })
  })
})

describe('비교견적', () => {
  const bid = (over: any = {}) => ({ items: 'Sơn cản trước', parts: 1_000_000, labor: 2_000_000, extra: 0, part_type: 'oem', duration_hours: 24, available_from: tomorrow(), valid_until: tomorrow(10), may_change: true, ...over })
  it('여러 업체 입찰, 개인정보 비공개, 수정 이력, 마감, 선택', async () => {
    const g2 = await shop(sa), far = await shop(sa, { region_id: 12, lat: 11.2, lng: 106.3 })
    const c = await withCar()
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: 'red' } }).png().toBuffer()
    const f = (await c.upload('quote', png)).json
    const k = key()
    const { id } = await c.ok('POST', '/quote-requests', { vehicle_id: c.v, region_id: 5, category_id: 8, items: 'Trầy cản trước', symptom: 'Va quệt', files: [f.id], key: k })
    assert.equal((await c.ok('POST', '/quote-requests', { vehicle_id: c.v, region_id: 5, category_id: 8, items: 'Trầy cản trước', key: k })).id, id)

    err(await far.get('/partner/requests/' + id), 404, 'request_closed')
    assert.equal((await far.get('/files/' + f.id)).status, 404)
    assert.equal((await garage.get('/files/' + f.id)).status, 200)
    const seen = (await garage.get('/partner/requests/' + id)).text
    for (const secret of [car.plate, c.phone.slice(1), 'Nguyễn An', 'user_id']) assert.ok(!seen.includes(secret), secret)

    await garage.ok('PUT', `/partner/requests/${id}/bid`, bid())
    await garage.ok('PUT', `/partner/requests/${id}/bid`, bid({ labor: 1_500_000 }))
    await g2.ok('PUT', `/partner/requests/${id}/bid`, bid({ labor: 3_000_000 }))
    const d = (await c.get('/quote-requests/' + id)).json
    assert.deepEqual(d.bids.map((b: any) => b.total), [2_500_000, 4_000_000])
    assert.equal((await one('SELECT count(*) n FROM bid_revisions WHERE bid_id=$1', [d.bids[0].id]))!.n, 2)

    await q('UPDATE quote_requests SET closes_at=now()-interval \'1 minute\' WHERE id=$1', [id])
    err(await g2.put(`/partner/requests/${id}/bid`, bid({ labor: 1 })), 409, 'request_closed')
    const pick = { bid_id: d.bids[0].id, date: tomorrow(2), time: '09:00', expected_total: 2_500_000 }
    err(await c.post(`/quote-requests/${id}/select`, { ...pick, expected_total: 1 }), 409, 'price_changed')
    const b = await c.ok('POST', `/quote-requests/${id}/select`, pick)
    assert.equal((await c.ok('POST', `/quote-requests/${id}/select`, pick)).id, b.id)
    err(await c.post(`/quote-requests/${id}/select`, { ...pick, bid_id: d.bids[1].id }), 409, 'request_closed')
    // 선택된 업체에만 연락처 공개
    assert.ok((await garage.get('/partner/bookings/' + b.id)).json.booking.customer_phone)
    err(await g2.get('/partner/bookings/' + b.id), 404, 'not_found')
  })
  it('견적이 없으면 만료되고 재요청할 수 있음', async () => {
    const c = await withCar()
    const base = { vehicle_id: c.v, region_id: 5, category_id: 7, items: 'Máy rung' }
    const { id } = await c.ok('POST', '/quote-requests', { ...base, key: key() })
    await q('UPDATE quote_requests SET closes_at=now()-interval \'1 minute\' WHERE id=$1', [id])
    await runJobs()
    assert.equal((await c.get('/quote-requests/' + id)).json.request.status, 'expired')
    await c.ok('POST', '/quote-requests', { ...base, parent_id: id, key: key() })
  })
})

describe('권한·파일', () => {
  it('역할별 관리자 기능 제한과 비밀번호 재확인', async () => {
    const c = await customer(), a = await admin('admin')
    for (const u of ['/admin/kpi', '/admin/list/users', '/admin/settings']) {
      err(await c.get(u), 403, 'forbidden')
      err(await garage.get(u), 403, 'forbidden')
      err(await new Client().get(u), 401, 'login_required')
    }
    await elevate(a)
    err(await a.post('/admin/policies', { rate: 1 }), 403, 'forbidden')
    const s2 = await admin()
    err(await s2.post('/admin/policies', { rate: 1 }), 403, 'elevation_required')
    err(await a.get('/admin/list/constructor'), 404, 'not_found')
  })
  it('직원은 매출·정산·설정에 접근 불가', async () => {
    const s = await customer('Thợ')
    await garage.ok('POST', '/partner/staff', { phone: s.phone })
    assert.equal((await s.get('/partner/bookings')).status, 200)
    assert.equal((await s.get('/partner/dashboard')).json.sales_month, null)
    err(await s.get('/partner/settlement'), 403, 'forbidden')
    err(await s.post('/partner/products', oil), 403, 'forbidden')
  })
  it('운영 중지 업체는 예약과 입찰 불가, 제한 업체는 노출 제외', async () => {
    const g = await shop(sa)
    const p = (await g.ok('POST', '/partner/products', oil)).id
    await sa.ok('POST', `/admin/shops/${g.id}`, { restricted: true })
    err(await book(await withCar(), '09:00', { product_id: p }), 409, 'shop_unavailable')
  })
  it('위장 파일 거부, 이미지는 재인코딩', async () => {
    const c = await customer()
    err(await c.upload('vehicle', Buffer.from('<script>alert(1)</script>'), 'x.png'), 400, 'invalid_file')
    err(await c.upload('banner', Buffer.from('x')), 403, 'forbidden')
    const jpg = await sharp({ create: { width: 3000, height: 20, channels: 3, background: 'blue' } }).withExif({ IFD0: { Copyright: 'SECRET-GPS' } }).jpeg().toBuffer()
    const f = (await c.upload('vehicle', jpg)).json
    assert.equal(f.mime, 'image/webp')
    const r = await c.get('/files/' + f.id)
    assert.ok(!r.text.includes('SECRET-GPS'))
    assert.equal((await (await customer()).get('/files/' + f.id)).status, 404)
  })
  it('KPI는 테스트 데이터를 제외하고 요청과 결제를 구분', async () => {
    const k = (await sa.get('/admin/kpi')).json
    const f = Object.fromEntries(k.funnel)
    assert.ok(f.requested >= f.confirmed && f.confirmed >= f.visited && f.visited >= f.completed && f.completed >= f.paid && f.paid >= f.closed && f.closed === 2)
    assert.equal(k.bookings.gmv, 2_100_000)
    assert.equal(k.commission.collected, 104_000)
    await q('UPDATE bookings SET is_test=true')
    assert.equal((await sa.get('/admin/kpi')).json.bookings.requested, 0)
    assert.ok((await sa.get('/admin/kpi?test=1')).json.bookings.requested > 0)
  })
  it('CSV 내려받기와 수식 주입 방지, 기본 정책 삭제 불가', async () => {
    await q(`UPDATE users SET name='=HYPERLINK("x")' WHERE id=(SELECT id FROM users WHERE role='customer' LIMIT 1)`)
    assert.match((await sa.get('/admin/list/users?format=csv')).text, /"'=HYPERLINK/)
    for (const l of ['shops', 'bookings', 'requests', 'commissions', 'policies', 'reviews', 'inquiries', 'audit']) assert.equal((await sa.get(`/admin/list/${l}?q=a&status=`)).status, 200, l)
    await elevate(sa)
    const id = (await one('SELECT id FROM commission_policies WHERE ended_at IS NULL AND category_id IS NULL AND shop_id IS NULL AND min_amount=0'))!.id
    err(await sa.del('/admin/policies/' + id), 404, 'default_policy_required')
  })
  it('콘텐츠·설정·문의', async () => {
    const b = await sa.ok('POST', '/admin/content/banners', { title_ko: '가', title_vi: 'A', link: '/gara', position: 'top', sponsored: true, starts_at: tomorrow(-2), sort: 1, active: true })
    assert.equal((await new Client().get('/home?region=5')).json.banners[0].id, b.id)
    assert.equal((await sa.post('/admin/content/banners', { title_ko: '가', title_vi: 'A', link: '//evil.com', position: 'top', sponsored: true, starts_at: tomorrow(), sort: 1, active: true })).status, 400)
    await elevate(sa)
    await sa.ok('PUT', '/admin/settings', { bid_window_minutes: 90 })
    await sa.ok('PUT', '/admin/translations', { key: 'nav.home', lang: 'vi', value: 'Nhà' })
    const c = await customer()
    err(await c.post('/inquiries', { ref_code: 'B-NOPE', body: 'Xin chào' }), 404, 'code_not_found')
    const i = await c.ok('POST', '/inquiries', { body: 'Xin chào' })
    await sa.ok('POST', `/admin/inquiries/${i.id}`, { reply: 'Chào bạn' })
    assert.equal((await c.get('/inquiries')).json[0].reply, 'Chào bạn')
  })
})
