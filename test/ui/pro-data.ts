// 전문가 화면 시험에 쓰는 예약. 서버가 전문가에게 주는 모양과 같다
type Row = Record<string, any>
const at = (min: number) => new Date(Date.now() + min * 60_000).toISOString()
const day = 1440
export function tidy() {
  let n = 0
  const make = (code: string, status: string, model: [string, string, number?], x: Row = {}): Row => {
    const path: Record<string, string[]> = { requested: [], accepted: ['accepted'], confirmed: ['accepted', 'confirmed'], inspecting: ['accepted', 'confirmed', 'inspecting'], reporting: ['accepted', 'confirmed', 'inspecting', 'reporting'], completed: ['accepted', 'confirmed', 'inspecting', 'reporting', 'completed'], disputed: ['accepted', 'confirmed', 'inspecting', 'reporting', 'completed', 'disputed'], cancelled: x.accepted_at ? ['accepted', 'cancelled'] : ['cancelled'], no_show: ['accepted', 'confirmed', 'no_show'] }
    const who: Record<string, string> = { requested: 'customer', confirmed: 'admin', disputed: 'customer', cancelled: x.cancelled_by, no_show: 'admin' }, steps = ['requested', ...path[status]]
    return { id: `00000000-0000-4000-8000-0000000000${String(++n).padStart(2, '0')}`, code, status, vehicle: { make: model[0], model: model[1], year: model[2] ?? null, fuel: 'gasoline', mileage: 1212 }, region_ko: '7군(푸미흥)', region_vi: 'Quận 7 (Phú Mỹ Hưng)', user_name: 'Khách ' + 'ABCDEFGHIJKLMNOP'[n - 1], mode: 'accompany', contract: true, slot_start: at(2 * day + n * 60), accept_by: at(200 + n), pay_by: at(300), accepted_at: status === 'requested' ? null : at(-300),
      price_inspection: 790_000, price_contract: 200_000, travel_fee: 50_000, total: 1_040_000, commission_rate: 50, share: 545_000, pay: null, cancel_reason: '', cancelled_by: null, ...x, events: steps.map((s, i) => ({ from_status: steps[i - 1] ?? null, to_status: s, actor_role: who[s] ?? 'expert', note: s === 'cancelled' ? x.cancel_reason : '', at: at(-600 + i * 60) })) }
  }
  const all = [
    make('K-NEW1', 'requested', ['Kia', 'Seltos', 2021], { accept_by: at(24.9) }), make('K-NEW2', 'requested', ['Mercedes-Benz', 'GLC 300 4MATIC AMG Line', 2022], { mode: 'proxy' }), make('K-NEW3', 'accepted', ['Toyota', 'Vios']),
    make('K-WORK1', 'confirmed', ['Hyundai', 'Tucson', 2020]), make('K-WORK2', 'reporting', ['Honda', 'City', 2019], { report_due: at(500) }), make('K-BAD1', 'disputed', ['Isuzu', 'D-Max', 2018], { pay: { state: 'disputed', amount: 545_000 } }),
    make('K-DONE1', 'completed', ['Mazda', 'CX-5', 2020], { slot_start: at(-9 * day), pay: { state: 'ready', amount: 474_000 } }), make('K-DONE2', 'completed', ['Ford', 'Everest', 2020], { slot_start: at(-day), pay: { state: 'window', amount: 474_000 } }),
    make('K-OFF1', 'cancelled', ['Kia', 'Morning', 2017], { accepted_at: null, cancelled_by: 'system', cancel_reason: 'accept_timeout', pay: { state: 'none', amount: 0 } }), make('K-OFF2', 'cancelled', ['VinFast', 'Lux A2.0', 2020], { cancelled_by: 'customer', cancel_reason: '다른 차를 사기로 했습니다', pay: { state: 'ready', amount: 80_000 } }), make('K-OFF3', 'no_show', ['Toyota', 'Camry', 2020], { pay: { state: 'none', amount: 0 } }),
  ]
  return { all, of: (code: string) => all.find((b) => b.code === code)!, closing: (sec: number) => [{ ...all[0], accept_by: at(sec / 60) }] }
}
