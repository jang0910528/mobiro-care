// 시험용 가짜 메일 서버. 실제로 보내지 않고 받은 메일을 GET /last?to= 로 돌려준다
import { createServer } from 'node:http'
export type Mail = { from: string; to: string[]; subject: string; text: string; auth?: string }
export function fakeMail(box: Mail[]) {
  return createServer(async (req, res) => {
    const json = (b: unknown, code = 200) => res.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(b))
    if (req.method === 'GET') return json(box.findLast((m) => m.to[0] === new URL(req.url!, 'http://x').searchParams.get('to')) ?? null)
    let s = ''; for await (const c of req) s += c
    const m = JSON.parse(s)
    if (m.to[0].startsWith('hong')) return json({ name: 'validation_error' }, 422)
    box.push({ ...m, auth: req.headers.authorization }); json({ id: String(box.length) })
  })
}
if (process.argv[1]?.endsWith('fake-mail.ts')) fakeMail([]).listen(Number(process.argv[2] || 4557), '127.0.0.1')
