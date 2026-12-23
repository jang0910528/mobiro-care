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
    ...[...server.matchAll(/notify(?:Shop)?\([^'`]*'(\w+)'/g)].map((m) => 'nt.' + m[1]).filter((k) => k !== 'nt.quote'),
  ].filter((k) => !k.endsWith('.'))
  assert.deepEqual([...new Set(used)].filter((k) => !(k in ko)), [])
})
