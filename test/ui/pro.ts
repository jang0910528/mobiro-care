// 전문가 앱 개선 요청(docs/SCREENS.md): 카드, 정렬 단추, 응답 기한, 취소 사유, 정산 이름, 접는 기록, 찾기와 돌아오기
import { createRequire } from 'node:module'
import { tidy } from './pro-data.ts'
const { chromium } = createRequire(import.meta.url)('playwright')
const CHECK = process.env.CHECK_URL || 'http://check.localhost:4000', PW = process.env.DEMO_PASSWORD!, OUT = process.env.SHOTS
const browser = await chromium.launch(), problems: string[] = []
const need = (ok: unknown, msg: string) => { if (!ok) problems.push(msg) }
const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
/** 서버의 예약 하나를 여러 상태로 바꿔 돌려준다. 다른 시험과 예약을 나눠 쓰지 않으려는 것이다 */
const data = tidy()
const open = async (width: number, lang = 'ko', jobs = data.all) => {
  const ctx = await browser.newContext({ viewport: { width, height: 844 }, locale: 'vi-VN', serviceWorkers: 'block' })
  await ctx.addInitScript((l: string) => { try { localStorage.setItem('lang', l) } catch {} }, lang)
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.on('pageerror', (e: Error) => problems.push('JS 오류: ' + e.message)); await p.goto(CHECK + '/expert')
  need(await p.evaluate(async ([email, password]: string[]) => (await fetch('/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json', 'x-requested-with': 'mobiro' }, body: JSON.stringify({ email, password }) })).ok, ['chuyengia3@demo.care', PW]), '로그인')
  const seen = { list: 0 }
  await p.route(/\/api\/check\/pro\/bookings$/, (r: any) => { seen.list++; return r.fulfill({ json: jobs }) })
  await p.route(/\/api\/check\/pro\/history/, (r: any) => { const w = new URL(r.request().url()).searchParams.get('q') ?? ''; return r.fulfill({ json: { more: false, rows: jobs.filter((b) => !w || [b.code, b.vehicle.model, b.user_name].join(' ').toLowerCase().includes(w.toLowerCase())) } }) })
  await p.route(/\/api\/check\/pro\/bookings\/[\w-]+$/, (r: any) => { const b = data.all.find((x) => r.request().url().endsWith(x.id)); return b ? r.fulfill({ json: { booking: b, events: b.events, dispute: null, review: null, pay: b.pay && { payout: null, payday: null, custom: false, ready_at: b.slot_start, ...b.pay } } }) : r.continue() })
  return { p, seen }
}
const look = async (p: any, name: string) => {
  await p.waitForLoadState('networkidle').catch(() => {})
  need(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' 가로로 넘침')
  // 글자가 칸을 넘어 잘리거나 삐져나오지 않는다
  const over = await p.evaluate(() => [...document.querySelectorAll('.ecard, .pcount button, .tabs a, .paybox, .bhead, .pcard, .pseg button, .hfind label')].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className || x.textContent))
  need(!over.length, `${name} 칸을 넘침: ${over}`)
  need(!(await p.evaluate(() => document.body.innerText.match(/\b(?:cst|ck|cp|cpo|f|actor|note)\.[a-z_0-9]+\b|\{\w+\}|NaN|undefined|Invalid Date/g))), name + ' 번역이 빠짐')
  if (OUT) await p.screenshot({ path: `${OUT}/r-${name}.png`, fullPage: true })
}
const run = async (n: string, f: () => Promise<void>) => { const t = Date.now(); try { await f() } catch (e) { problems.push(n + ': ' + (e as Error).message.slice(0, 300)) } console.log('✔', n, Date.now() - t + 'ms') }
const rgb = (l: any, k: string) => l.evaluate((e: Element, k: string) => getComputedStyle(e).getPropertyValue(k), k)

await Promise.all([
  run('홈: 인증 마크, 네 칸, 정렬 단추와 카드', async () => {
    const { p } = await open(390); await p.goto(CHECK + '/expert/?tab=new'); await p.locator('.ecard').first().waitFor(); await look(p, 'home')
    need(/^\/experts\//.test(await p.locator('.pid h2 .pmark').getAttribute('href')), '인증 마크가 공개 프로필로 가지 않음'); need(!(await p.getByText('MOBIRO 인증').count()), '없애기로 한 인증 단추가 남음')
    need((await p.locator('.phero .pcard').boundingBox()).height < 112, '프로필 카드가 높음')
    need(await rgb(p.locator('.pcount [aria-selected=true]'), 'border-top-color') === 'rgb(49, 95, 245)', '고른 칸의 테두리가 브랜드 색이 아님')
    need((await p.locator('.pcount button svg').evaluateAll((l: Element[]) => l.map((x) => getComputedStyle(x).color))).join('|') === 'rgb(49, 95, 245)|rgb(245, 158, 11)|rgb(16, 185, 129)|rgb(100, 116, 139)', '칸 아이콘 색이 다름')
    need(await p.locator('.psort button').count() === 3, '예약이 둘 이상인데 정렬 단추가 없음')
    const card = flat(await p.locator('.ecard').first().innerText()); for (const x of ['응답 마감 25분', 'Kia Seltos', '7군(푸미흥) · 동행 검수']) need(card.includes(x), `홈 카드에 없음: ${x} / ${card}`)
    for (const x of ['Khách', '정산금액', '예약번호', '예약 확인']) need(!card.includes(x), `홈 카드가 짧지 않음: ${x} / ${card}`)
    need(await p.locator('.ecard .mpic img').count() && !(await p.locator('.car-art').count()), '차 그림 대신 로고가 아님')
    for (const [name, text] of [['진행', 'City'], ['완료', 'CX-5'], ['취소', '취소됨']]) { await p.getByRole('tab', { name }).click(); await p.locator('.ecard', { hasText: text }).first().waitFor(); await look(p, 'home-' + name); const tall = await p.locator('.bcard').evaluateAll((l: Element[]) => l.map((x) => Math.round(x.getBoundingClientRect().height)).filter((h) => h > 100)); need(!tall.length, `${name} 홈 카드가 높음 ${tall}`) }
    await p.locator('.ball', { hasText: '전체 이력 보기' }).click(); await p.waitForURL(/working\?tab=history/); await p.goto(CHECK + '/expert/?tab=off'); await p.locator('.bcard').first().click(); await p.locator('.offbox').waitFor()
    await p.context().close()
    for (const n of [0, 1]) { const { p } = await open(390, 'ko', data.all.filter((b) => b.status === 'requested').slice(0, n)); await p.goto(CHECK + '/expert/?tab=new'); await p.locator(n ? '.ecard' : '.pempty').first().waitFor(); need(!(await p.locator('.psort').count()), `예약이 ${n}건인데 정렬 단추가 보임`); await look(p, `home-${n}`); await p.context().close() }
  }),
  run('홈: 많아도 묶음마다 다섯 건만 보이고 나머지는 그 탭에서 본다', async () => {
    const many = (code: string, n: number) => Array.from({ length: n }, (_, i) => ({ ...data.of(code), id: data.of(code).id.slice(0, -4) + (code === 'K-NEW1' ? 'a0' : 'b0') + String(i).padStart(2, '0'), code: code + i, slot_start: new Date(Date.now() + (i - 20) * 864e5).toISOString() }))
    const { p } = await open(390, 'ko', [...many('K-NEW1', 7), ...many('K-OFF1', 12)]); await p.goto(CHECK + '/expert/?tab=off'); await p.locator('.bcard').first().waitFor(); need(await p.locator('.bcard').count() === 5, '취소가 다섯 건보다 많이 보임'); need(await p.locator('.pcount .off b').innerText() === '12', '취소 건수가 다름'); await look(p, 'home-many')
    const at = await p.locator('.bcard .strong').allInnerTexts(), day = (i: number) => { const d = new Date(Date.now() + (i - 20) * 864e5 + 7 * 3600e3), n = String(d.getUTCDate()).padStart(2, '0'); return d.getUTCFullYear() === new Date(Date.now() + 7 * 3600e3).getUTCFullYear() ? n + '일' : `${d.getUTCFullYear()}. ${String(d.getUTCMonth() + 1).padStart(2, '0')}. ${n}.` }; need(at[0].includes(day(11)) && at[4].includes(day(7)), '최근 취소가 위에 없음: ' + at)
    await p.goto(CHECK + '/expert/?tab=new'); await p.locator('.bcard').first().waitFor(); need(await p.locator('.bcard').count() === 5, '새 신청이 다섯 건보다 많이 보임'); await p.getByRole('link', { name: '전체 7건 보기' }).click(); await p.waitForURL(/expert\/bookings/); await p.locator('.pfresh').waitFor(); await p.locator('.bcard').nth(6).waitFor(); need(await p.locator('.bcard').count() === 7 && await p.locator('.ecard').count() === 7, '예약 탭에 모두 나오지 않음'); const one = flat(await p.locator('.bcard').first().innerText()); need(one.includes('응답 마감') && !/정산금액|예약번호|Khách/.test(one), '예약 탭 카드가 홈과 다름: ' + one); await look(p, 'jobs-many'); await p.context().close()
  }),
  run('응답 기한이 지나면 카드에 알리고 목록을 새로 받는다', async () => {
    const { p, seen } = await open(390, 'ko', data.closing(14)); await p.goto(CHECK + '/expert/bookings'); await p.locator('.bcard .duechip:not(.over)').waitFor(); const n = seen.list
    await p.locator('.bcard .duechip.over', { hasText: '응답 기한이 지났습니다' }).waitFor({ timeout: 25_000 }); await p.waitForTimeout(300); need(seen.list > n, '기한이 지났는데 예약을 새로 받지 않음'); await p.context().close()
  }),
  run('상세: 정산 내역과 접는 진행 기록', async () => {
    const { p } = await open(390); await p.goto(CHECK + '/expert/bookings/' + data.of('K-WORK1').id); await p.locator('.earn').waitFor(); await look(p, 'detail'); need(flat(await p.locator('.bdetail .prog').innerText()) === '확정 검수 리포트 완료' && await p.locator('.prog .past').count() === 1, '상세에 진행 단계가 없음')
    const t = flat(await p.locator('.esum').innerText()); need(t.startsWith('정산 내역 기본 검수비 790.000 ₫ 계약서 작성 동행 200.000 ₫ 출장비 50.000 ₫ 모비로 이용료 (50%) -495.000 ₫ 예상 정산금액 545.000 ₫ 출장비는 모비로 이용료 부과 대상에서 제외됩니다.'), '정산 내역이 다름: ' + t)
    need(flat(await p.locator('.bhead').innerText()).includes('동행 검수 · 계약서 작성 동행'), '위 카드에 검수 방식이 없음'); need((await p.locator('.info').innerText()).includes('1,212km'), '주행거리 단위가 없음')
    const log = p.locator('.efoldcard'); need(flat(await log.innerText()) === '진행 기록 (3)' && !(await log.locator('li').first().isVisible()), '진행 기록이 처음부터 펼쳐짐')
    await log.locator('summary').click(); need((await log.locator('li b').allInnerTexts()).join('|') === '입금 확인, 예약 확정|예약 수락|예약 신청 접수', '진행 기록이 다름'); await p.context().close()
  }),
  run('상세: 취소된 예약은 사유와 최종 지급금액을 먼저 보인다', async () => {
    const { p } = await open(390); await p.goto(CHECK + '/expert/bookings/' + data.of('K-OFF1').id); await p.locator('.offbox').waitFor(); await look(p, 'off')
    need(flat(await p.locator('.offbox').innerText()) === '전문가 응답 기한 초과 정해진 시간 내에 응답하지 않아 예약이 취소되었습니다.', '취소 사유가 다름')
    need(flat(await p.locator('.esum .paybox').innerText()) === '최종 지급금액 0 ₫' && await p.getByText('예약 취소로 인해 지급되는 금액이 없습니다.').isVisible(), '최종 지급금액이 다름'); need(!(await p.locator('.earn').isVisible()), '예상 내역이 처음부터 보임')
    await p.getByText('예상 정산 내역 보기').click(); need(await p.locator('.earn').isVisible(), '예상 내역이 펼쳐지지 않음'); need(await p.locator('.earn tr').evaluateAll((l: Element[]) => l.every((r) => { const [a, b] = [...r.children].map((x) => x.getBoundingClientRect()); return Math.abs(a.top - b.top) < 2 && Math.abs(b.right - l[0].getBoundingClientRect().right) < 2 })), '예상 내역의 금액이 줄에서 벗어남'); await p.locator('.efoldcard summary').click()
    need(flat(await p.locator('.efoldcard li').first().innerText()).startsWith('예약 자동 취소') && flat(await p.locator('.efoldcard li').first().innerText()).endsWith('자동 처리 · 전문가 응답 기한 초과'), '자동 취소 기록이 다름'); await look(p, 'off-open')
    await p.goto(CHECK + '/expert/bookings/' + data.of('K-OFF2').id); await p.locator('.offbox').waitFor(); need(flat(await p.locator('.offbox').innerText()) === '고객이 예약을 취소함 다른 차를 사기로 했습니다' && flat(await p.locator('.paybox').innerText()) === '최종 지급금액 80.000 ₫', '고객이 취소한 예약이 다름')
    await p.goto(CHECK + '/expert/bookings/' + data.of('K-BAD1').id); await p.locator('.paybox').waitFor(); need(flat(await p.locator('.paybox').innerText()) === '최종 지급금액 지급금액 확인 중', '정해지지 않은 금액을 숫자로 보임'); await p.context().close()
  }),
  run('진행 관리: 찾기, 초기화, 카드와 돌아온 자리', async () => {
    const { p } = await open(390); await p.goto(CHECK + '/expert/working?tab=done'); await p.locator('.ecard').first().waitFor()
    const brief = async (at: string, n: number) => { const c = p.locator('.ecard'); need(await c.count() === n && await p.locator('.bcard').count() === n, `${at}: 카드가 짧지 않거나 건수가 다름 ${await c.count()}`); const t = flat((await c.allInnerTexts()).join(' ')); for (const x of ['Khách', '정산', '예약번호', '기한 초과']) need(!t.includes(x), `${at} 카드에 ${x}`); const tall = await c.evaluateAll((l: Element[]) => Math.max(...l.map((x) => x.getBoundingClientRect().height))); need(tall <= 100, `${at} 카드가 높음 ${tall}`) }
    await brief('완료', 2); await look(p, 'work-done'); await p.getByRole('tab', { name: '진행', exact: false }).first().click(); await p.locator('.bcard', { hasText: 'Tucson' }).waitFor(); await brief('진행', 3); await look(p, 'work-now')
    need(await rgb(p.locator('.pseg [aria-selected=true]'), 'background-color') === 'rgb(49, 95, 245)', '고른 탭이 브랜드 색이 아님')
    await p.getByRole('tab', { name: '취소' }).click(); await p.locator('.bcard', { hasText: 'Camry' }).waitFor(); await brief('취소', 3); await look(p, 'work-off')
    await p.getByRole('tab', { name: '전체 이력' }).click(); await p.locator('.hist .ecard').first().waitFor(); need((await p.locator('.hfind input').boundingBox()).height === 48 && (await p.locator('.hfind select').boundingBox()).height === 48, '찾는 칸의 높이가 48이 아님')
    await p.getByLabel('검색').fill('없는차'); await p.getByRole('button', { name: '필터 초기화' }).click(); await p.locator('.hist .ecard').first().waitFor(); need(await p.getByLabel('검색').inputValue() === '', '초기화해도 검색어가 남음')
    await p.getByLabel('검색').fill('Khách'); await p.waitForURL(/q=/); await p.locator('.hist .ecard').first().waitFor(); await look(p, 'work-history'); await p.evaluate(() => scrollTo(0, 900)); await p.waitForTimeout(200); const y = await p.evaluate(() => scrollY)
    await p.locator('.hist .ecard').nth(4).evaluate((e: HTMLElement) => e.click()); await p.locator('.bhead').waitFor(); need(await p.evaluate(() => scrollY) === 0, '상세가 맨 위에서 시작하지 않음'); await p.waitForTimeout(200)
    await p.locator('.bar .icon').first().click(); await p.locator('.hist .ecard').first().waitFor(); await p.waitForTimeout(400)
    need(await p.getByRole('tab', { name: '전체 이력', selected: true }).count() && await p.getByLabel('검색').inputValue() === 'Khách', '돌아오면 탭이나 검색어가 바뀜'); const z = await p.evaluate(() => scrollY); need(y > 500 && Math.abs(z - y) < 3, `돌아오면 자리가 바뀜: ${y} → ${z}`); await p.context().close()
  }),
  run('정산 관리: 정산 예정금액과 계좌 이름표', async () => {
    const { p } = await open(390); const real = await p.evaluate(async () => (await fetch('/api/check/pro/payouts')).json())
    for (const [state, name, notice] of [['waiting', '인증 대기', 0], ['ok', '인증 완료', 0], ['rejected', '재등록 필요', 1]] as const) {
      await p.unroute(/expert\/payouts$/); await p.route(/\/api\/check\/pro\/payouts$/, (r: any) => r.fulfill({ json: { ...real, bank: { ...real.bank, bin: real.bank.bin ?? '970436', account: '00112233', state, note: state === 'rejected' ? '이름이 다릅니다' : '' }, waiting: state === 'ok' ? [] : real.waiting, history: state === 'ok' ? [] : real.history } }))
      await p.goto(CHECK + '/expert/payouts'); await p.locator('.pacct').waitFor(); const t = flat(await p.locator('.payday').innerText()); need(/^정산 예정금액 [\d.]+ ₫ 정산 예정일 .+\*\*\*\*2233 /.test(t) && t.endsWith(name), '정산 카드가 다름: ' + t); need(await p.locator('main > .next').count() === notice, `${name}인데 안내가 ${notice ? '없음' : '겹침'}`); await look(p, 'pay-' + state)
    }
    await p.goto(CHECK + '/expert/payouts'); await p.locator('.pacct').click(); await p.waitForURL(/profile\/bank/); await p.context().close()
  }),
  ...([[320, 'vi'], [320, 'ko'], [390, 'vi'], [768, 'ko'], [1280, 'vi']] as const).map(([w, l]) => run(`넘침 없음 ${w} ${l}`, async () => {
    const { p } = await open(w, l)
    for (const [u, s] of [['/?tab=new', '.ecard'], ['/bookings', '.ecard'], ['/working', '.ecard'], ['/working?tab=done', '.ecard'], ['/working?tab=off', '.ecard'], ['/working?tab=history', '.ecard'], ['/payouts', '.payday'], ['/profile', '.pid'], ['/bookings/' + data.of('K-WORK1').id, '.earn'], ['/bookings/' + data.of('K-OFF1').id, '.offbox'], ['/bookings/' + data.of('K-NEW1').id, '.duerow']]) {
      await p.goto(CHECK + '/expert' + u); await p.locator(s).first().waitFor(); await look(p, `${w}-${l}${u.replace(/\W+/g, '_').slice(0, 22)}`)
      need(await p.evaluate(() => { scrollTo(0, 1e6); const bar = innerWidth < 1024 ? document.querySelector('.tabs')!.getBoundingClientRect().top : innerHeight, last = [...document.querySelectorAll('main *')].filter((x) => x.checkVisibility({ contentVisibilityAuto: true })).reduce((y, x) => Math.max(y, x.getBoundingClientRect().bottom), 0); return last <= bar }), `${w} ${l} ${u} 내용이 아래 메뉴에 가림`)
    }
    await p.context().close()
  })),
])
await browser.close()
console.log(problems.length ? `✖ 문제 ${problems.length}건\n` + [...new Set(problems)].join('\n') : '✔ 문제 없음')
process.exit(problems.length ? 1 : 0)
