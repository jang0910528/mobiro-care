import assert from 'node:assert/strict'
import { readdirSync as readdir, readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { digest, type Answer, type Weight } from '../shared/inspection.ts'
import { adviceOf, levelOf, PARTS, partsOf, seenIn, showroomOf, tally, VIEW_PARTS } from '../shared/showroom.ts'

const item = (code: string, answer: Answer, weight: Weight = 'normal') => ({ code, answer, weight, name_ko: code, name_vi: code, phrases: [], note: '', cost_min: null, cost_max: null, photos: [] })
describe('쇼룸: 검수 결과를 차의 부위에 붙인다', () => {
  it('필수 사진은 그 부위가 나온 것만 부위에 붙인다', () => {
    const p = ['front', 'left', 'tire_fl', 'vin'].map((item) => ({ item, file: 'f-' + item })), at = (x: any) => seenIn(x, p).map((y) => y.file)
    assert.deepEqual([at('door_fl'), at('door_fr'), at('tire_fl'), at('front_bumper'), at('frame')], [['f-left'], [], ['f-tire_fl'], ['f-front'], []])
    assert.ok(!PARTS.some((x) => at(x).includes('f-vin')), '차대번호 사진이 부위에 나옴')
  })
  it('답과 중요도로 색을 정하고 해당 없음은 표시하지 않는다', () => {
    const at = (a: Answer, w: Weight) => levelOf({ answer: a, weight: w })
    assert.deepEqual([at('ok', 'safety'), at('unknown', 'normal'), at('na', 'normal')], ['ok', 'unknown', null])
    assert.deepEqual([at('caution', 'normal'), at('caution', 'major'), at('caution', 'safety')], ['caution', 'caution', 'repair'])
    assert.deepEqual([at('defect', 'normal'), at('defect', 'major'), at('defect', 'safety')], ['repair', 'repair', 'danger'])
  })
  it('한 부위에 여럿이면 가장 위험한 것이 대표 색이고 미확인은 정상이 되지 않는다', () => {
    const s = [{ code: 'engine', items: [item('engine1', 'ok'), item('engine3', 'unknown'), item('engine11', 'caution')] }, { code: 'drive', items: [item('drive1', 'ok'), item('drive3', 'unknown')] }]
    const p = new Map(showroomOf(s).map((x) => [x.part, x]))
    assert.equal(p.get('engine')!.level, 'caution'); assert.equal(p.get('transmission')!.level, 'unknown')
    assert.deepEqual(p.get('engine')!.items.map((x) => x.level), ['caution', 'unknown', 'ok'])
  })
  it('리포트는 안전 이상, 중요 이상, 그 밖의 이상, 주의 순서로 보인다', () => {
    const d = digest([{ code: 'x', items: [item('a', 'caution', 'safety'), item('b', 'defect'), item('c', 'defect', 'major'), item('d', 'ok'), item('e', 'defect', 'safety')] }])
    assert.deepEqual(d.issues.map((i) => i.code), ['e', 'c', 'b', 'a'])
  })
  it('전문가가 자리를 정하면 그 부위에만, 아니면 항목이 다루는 부위 모두에 붙인다', () => {
    const s = [{ code: 'body', items: [item('body4', 'caution', 'major')] }]
    assert.deepEqual(showroomOf(s).map((x) => x.part), ['door_fl', 'door_rl'])
    assert.deepEqual(showroomOf(s, { body4: ['door_rl'] }).map((x) => x.part), ['door_rl'])
    assert.deepEqual(showroomOf(s, { body4: ['nowhere'] }).map((x) => x.part), ['door_fl', 'door_rl'])
  })
  it('체크리스트의 모든 항목이 있는 부위로 이어진다', () => {
    const sql = readFileSync('db/migrations/' + readdir('db/migrations').find((f) => readFileSync('db/migrations/' + f, 'utf8').includes('"engine15"'))!, 'utf8')
    const codes = [...new Set([...sql.matchAll(/"code":\s*"((?:doc|frame|body|flood|engine|drive|ev|hybrid|under|brake|elec|cabin|road)\d+)"/g)].map((m) => m[1]!))]
    assert.ok(codes.length > 120, String(codes.length))
    for (const c of codes) { const p = partsOf(c, c.replace(/\d+$/, '')); assert.equal(p.length > 0, !c.startsWith('doc'), c); for (const x of p) assert.ok((PARTS as readonly string[]).includes(x), `${c} ${x}`) }
    // 나중에 더한 항목은 묶음의 기본 부위로
    assert.deepEqual(partsOf('engine99', 'engine'), ['engine'])
  })
  it('화면 묶음은 모든 부위를 빠짐없이 담는다', () => assert.deepEqual([...new Set(Object.values(VIEW_PARTS).flat())].sort(), [...PARTS].sort()))
  it('개수는 부위가 아니라 검수 항목으로 센다', () => assert.deepEqual(tally([{ code: 'brake', items: [item('brake1', 'caution', 'safety'), item('brake2', 'ok', 'safety'), item('brake5', 'na')] }]), { danger: 0, repair: 1, caution: 0, unknown: 0, ok: 1 }))
  it('구매 참고 의견은 정해진 기준으로만 고른다', () => {
    const n = (x: object) => ({ danger: 0, repair: 0, caution: 0, unknown: 0, ok: 9, ...x })
    assert.equal(adviceOf('A', n({})), 1); assert.equal(adviceOf('B', n({ repair: 1, unknown: 3 })), 2); assert.equal(adviceOf('B', n({ unknown: 1 })), 3)
    assert.equal(adviceOf(null, n({ repair: 1, unknown: 30 })), 3); assert.equal(adviceOf('C', n({ caution: 9 })), 4); assert.equal(adviceOf('C', n({ danger: 1 })), 5)
  })
  it('3D 모델에는 이름이 같은 부위가 있다', () => {
    const b = readFileSync('web/src/check/showroom/sedan.glb'), names = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()).nodes.map((n: any) => n.name)
    for (const p of PARTS) if (!['frame', 'aircon', 'glass', 'mirror'].includes(p)) assert.ok(names.includes(p), p)
    // 서버리스 응답 한도(4.5MB)보다 작아야 압축을 못 받는 기기에서도 열린다
    assert.ok(b.length < 4.4e6, String(b.length))
  })
})
