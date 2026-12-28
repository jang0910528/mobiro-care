import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

/** 시험용 OpenAI 흉내. 받은 요청을 모으고, answer가 정한 답을 같은 모양으로 돌려준다 */
export async function fakeAi(port = 0) {
  const ai = {
    seen: [] as { auth: string; body: any; input: any }[], url: '', delay: 0, status: 200,
    /** 기본 답: 초안은 짧은 글, 번역은 표시를 붙인 원문 */
    answer: (input: any): unknown => (input.texts ? { texts: input.texts.map((t: any) => ({ id: t.id, text: `${input.to === 'ko' ? '번역' : 'Dịch'}: ${t.text}` })) } : { opinion: input.language === 'ko' ? '차 상태를 직접 확인했습니다. 앞 범퍼 흠집을 보고 결정하세요.' : 'Xe đã được kiểm tra trực tiếp. Nên xem kỹ vết trầy ở cản trước.' }),
    close: () => new Promise((ok) => { server.closeAllConnections(); server.close(ok) }),
  }
  const server = createServer(async (req, res) => {
    let raw = ''
    for await (const c of req) raw += c
    const body = JSON.parse(raw), input = JSON.parse(body.input)
    ai.seen.push({ auth: req.headers.authorization ?? '', body, input })
    if (ai.delay) await new Promise((ok) => setTimeout(ok, ai.delay))
    const out = ai.answer(input)
    res.writeHead(ai.status, { 'content-type': 'application/json' }).end(JSON.stringify(ai.status === 200 ? { status: 'completed', output: [{ type: 'reasoning', summary: [] }, { type: 'message', content: [{ type: 'output_text', text: typeof out === 'string' ? out : JSON.stringify(out) }] }], usage: { input_tokens: 100, output_tokens: 50 } } : { error: { message: 'no' } }))
  })
  await new Promise<void>((ok) => server.listen(port, '127.0.0.1', ok))
  ai.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  return ai
}
// UI 시험에서 따로 띄울 때: node test/fake-ai.ts 4555
if (process.argv[1] === import.meta.filename) console.log((await fakeAi(Number(process.argv[2] ?? 4555))).url)
