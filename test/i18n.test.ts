import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { it } from 'node:test'
const read = (l: string) => JSON.parse(readFileSync(`shared/i18n/${l}.json`, 'utf8')) as Record<string, string>
const ko = read('ko'), vi = read('vi')
const src = (dir: string): string => readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f)).map((f) => readFileSync(`${dir}/${f}`, 'utf8')).join('\n')

it('두 언어의 키와 매개변수가 같다', () => {
  assert.deepEqual(Object.keys(ko).sort(), Object.keys(vi).sort())
  const params = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort()
  for (const k of Object.keys(ko)) assert.deepEqual(params(ko[k]), params(vi[k]), k)
})
it('화면에서 쓰는 키와 서버 오류 코드가 모두 번역되어 있다', () => {
  const web = src('web/src'), server = src('server')
  const used = [
    ...[...web.matchAll(/\bt\('([\w.]+)'/g)].map((m) => m[1]),
    ...[...web.matchAll(/\bt\([^()'`]*(?:\([^()]*\))?[^()'`]*\? '([\w.]+)' : '([\w.]+)'/g)].flatMap((m) => [m[1], m[2]]),
    ...[...web.matchAll(/'((?:an|pn|nav|po|settle)\.\w+)'/g)].map((m) => m[1]),
    ...[...server.matchAll(/(?:fail|AppError)\(\d+, '(\w+)'/g)].map((m) => 'err.' + m[1]),
    ...[...server.matchAll(/must\(.*?'(\w+)'\)(?:$|[;,)])/gm)].map((m) => 'err.' + m[1]).filter((k) => !/err\.(requested|due|banner|disputed|no_show|reviewing|waived|r|u|s|b)$/.test(k)),
    ...[...server.matchAll(/notify(?:Shop)?\([^'`\n]*'(\w+)'/g)].map((m) => 'nt.' + m[1]).filter((k) => k !== 'nt.quote'),
  ].filter((k) => !k.endsWith('.'))
  assert.deepEqual([...new Set(used)].filter((k) => !(k in ko)), [])
})

/* ── 영어: MOBIRO CHECK의 고객·전문가 화면 ── */
const en = read('en'), names = JSON.parse(readFileSync('shared/i18n/names.en.json', 'utf8')) as Record<string, string>
it('영어는 한국어와 매개변수가 같고 한글이 섞이지 않는다', () => {
  const params = (s: string) => [...new Set(s.match(/\{\w+\}/g) ?? [])].sort()
  for (const k of Object.keys(en)) { assert.ok(k in ko, k); assert.deepEqual(params(en[k]!), params(ko[k]!), k); assert.doesNotMatch(en[k]!, /[가-힣]/, k) }
})
it('체크 화면에서 쓰는 문구가 모두 영어로 있다', () => {
  const file = (f: string) => readFileSync(f, 'utf8')
  const web = src('web/src/check') + ['web/src/customer/Me.tsx', 'web/src/shell.tsx', 'web/src/ui.tsx', 'web/src/lib.tsx', 'web/src/period.tsx', 'web/src/update.ts', 'web/src/Map.tsx', 'server/check/pdf.ts', 'shared/check.ts', 'shared/showroom.ts', 'shared/inspection.ts'].map(file).join('\n')
  const server = new Set([...(src('server/check') + file('server/auth.ts') + file('server/core.ts') + file('server/files.ts') + file('server/app.ts')).matchAll(/'(\w+)'/g)].map((m) => m[1]))
  const said = new Set([...web.matchAll(/'([\w.]+)'/g)].map((m) => m[1]!)), heads = [...new Set([...[...web.matchAll(/`([a-z]\w*\.\w*)\$\{/g)].map((m) => m[1]!), ...[...said].filter((x) => /^\w+\.(\w*_)?$/.test(x))])].filter((h) => h !== 'err.' && h !== 'nt.')
  const used = Object.keys(ko).filter((k) => said.has(k) || heads.some((h) => k.startsWith(h)) || (/^(err|nt)\./.test(k) && server.has(k.split('.')[1])))
  assert.ok(used.length > 1300); assert.deepEqual(used.filter((k) => !(k in en)), [])
})
it('검수 항목, 지역, 차급에 영어 이름이 있다', () => {
  const sql = readdirSync('db/migrations').map((f) => readFileSync('db/migrations/' + f, 'utf8')).join('\n'), want = [...sql.matchAll(/"(?:name_vi|how_vi|vi)":\s*"([^"]+)"/g)].map((m) => m[1]!)
  assert.ok(want.length > 200, String(want.length)); assert.deepEqual([...new Set(want)].filter((x) => !names[x]), [])
})
