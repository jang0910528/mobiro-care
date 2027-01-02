import assert from 'node:assert/strict'
import { it } from 'node:test'
import ko from '../shared/i18n/ko.json' with { type: 'json' }
import vi from '../shared/i18n/vi.json' with { type: 'json' }
import type { ReportItem } from '../shared/inspection.ts'
import { toBuy, todoText } from '../shared/tobuy.ts'

const item = (code: string, weight: string, answer: string, o: Partial<ReportItem> = {}) => ({ code, weight, answer, name_ko: '앞 타이어', name_vi: 'Lốp trước', phrases: [], note: '', cost_min: null, cost_max: null, photos: [], ...o }) as ReportItem
const acts = (section: string, ...items: ReportItem[]) => toBuy([{ code: section, items }]).list.map((x) => x.act).join()
const t = (d: Record<string, string>) => (k: string, p: Record<string, unknown> = {}) => d[k]!.replace(/\{(\w+)\}/g, (_, x) => String(p[x]))
const NEED = { ko: '교체 필요', vi: 'Cần thay' }, PAINT = { ko: '재도장', vi: 'Sơn lại' }

it('전문가가 고른 답으로만 할 일을 나눈다', () => {
  assert.equal(acts('brake', item('brake1', 'safety', 'caution', { phrases: [NEED] })), 'replace')
  // 교체하라고 적지 않았으면 교체라고 하지 않는다
  assert.equal(acts('brake', item('brake6', 'safety', 'caution')), 'repair')
  assert.equal(acts('engine', item('engine9', 'major', 'defect')), 'repair')
  assert.equal(acts('frame', item('frame1', 'safety', 'defect')), 'ask'); assert.equal(acts('doc', item('doc7', 'major', 'caution')), 'ask')
  assert.equal(acts('body', item('body4', 'major', 'caution', { phrases: [PAINT] })), 'ask'); assert.equal(acts('doc', item('doc8', 'normal', 'unknown', { note: '-' })), 'ask')
  assert.equal(acts('road', item('road3', 'major', 'caution')), 'check'); assert.equal(acts('elec', item('elec5', 'major', 'caution')), 'check')
  assert.equal(acts('engine', item('engine1', 'major', 'ok'), item('engine14', 'major', 'na')), '')
})
it('가벼운 주의는 세기만 하고, 추가 점검 표시는 따로 올린다', () => {
  const scratch = item('body1', 'normal', 'caution', { phrases: [{ ko: '긁힘', vi: 'Trầy xước' }] })
  assert.deepEqual(toBuy([{ code: 'body', items: [scratch] }]), { list: [], rest: 1 })
  assert.equal(acts('body', { ...scratch, recheck: true }), 'check'); assert.equal(acts('engine', item('engine9', 'major', 'defect', { recheck: true })), 'repair,check')
})
it('교체와 정비, 사유, 추가 점검 순서이고 같은 이유로 못 본 곳은 묶는다', () => {
  const x = toBuy([{ code: 'flood', items: [item('flood9', 'major', 'unknown', { note: '리프트 없음' })] }, { code: 'doc', items: [item('doc1', 'major', 'defect')] }, { code: 'under', items: [item('under1', 'safety', 'unknown', { note: '리프트 없음' }), item('under3', 'major', 'defect'), item('under2', 'safety', 'defect')] }])
  assert.deepEqual(x.list.map((y) => y.items.map((i) => i.code).join('+')), ['under2', 'under3', 'doc1', 'flood9+under1'])
})
it('문장의 조사와 대소문자가 맞다', () => {
  const r = { act: 'replace' as const, items: [item('brake1', 'safety', 'caution')] }, a = { act: 'ask' as const, items: [item('body4', 'major', 'caution', { phrases: [PAINT], spots: ['door_fl'] })] }
  assert.equal(todoText(r, 'ko', t(ko)), '앞 타이어를 교체하세요.'); assert.equal(todoText(r, 'vi', t(vi)), 'Hãy thay lốp trước.')
  assert.equal(todoText({ act: 'check', items: [item('elec6', 'major', 'caution', { name_ko: '충전 전압', name_vi: 'ABS' })] }, 'ko', t(ko)), '충전 전압을 추가로 점검하세요.')
  // 이름이 부품이 아니면 그 부품을 바꾸라고 적는다
  assert.equal(todoText({ act: 'replace', items: [item('elec5', 'major', 'caution', { name_ko: '배터리(12V) 전압', name_vi: 'Điện áp ắc quy 12V' })] }, 'ko', t(ko)), '배터리(12V) 전압 관련 부품이나 소모품을 교체하세요.')
  assert.equal(todoText(a, 'ko', t(ko)), '왼쪽 앞문 재도장 사유를 판매자에게 확인하세요.')
})
