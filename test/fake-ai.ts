import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'

const W = (l: string, ko: string, vi: string, en: string) => (l === 'ko' ? ko : l === 'en' ? en : vi)
/** 쇼룸의 분석: 받은 항목의 이름과 코드로 쓴 짧은 글 */
function analysis({ language: l, findings: f, could_not_check: u, normal: n }: any) {
  const p = (list: any[], ko: string, vi: string, en: string) => list.slice(0, 3).map((i) => ({ text: W(l, `${i.item}: ${ko}`, `${i.item}: ${vi}`, `${i.item}: ${en}`), codes: [i.code] }))
  return { lead: W(l, '기본 상태는 정상으로 확인되었습니다. 아래 결함을 먼저 확인하세요.', 'Tình trạng cơ bản bình thường. Nên xem các lỗi bên dưới trước.', 'The basic condition is normal. Check the defects below first.'),
    good: p(n.filter((i: any) => i.importance !== 'normal'), '정상으로 확인', 'bình thường', 'normal'), bad: p(f, '살펴볼 곳입니다', 'cần chú ý', 'needs attention'), safe: p(f.filter((i: any) => i.importance === 'safety'), '안전 항목이라 먼저 고치세요', 'hạng mục an toàn, nên sửa trước', 'a safety item, repair it first'),
    before: p(f, '수리 기록을 판매자에게 물어보세요', 'hỏi người bán về lịch sử sửa chữa', 'ask the seller for repair records'), after: p(f, '구매 뒤 정비하세요', 'bảo dưỡng sau khi mua', 'service it after buying'), deal: p(f, '협상할 때 말할 수 있습니다', 'có thể nêu khi thương lượng', 'can be raised when negotiating'), miss: p(u, '추가로 확인하세요', 'cần kiểm tra thêm', 'check it further') }
}
const talk = ({ language: l, report: r, question }: any) => ({ answer: W(l, `검수 기록을 보면 ${r.findings[0]?.item ?? '이상'} 부분을 먼저 확인하는 것이 좋습니다.`, `Theo hồ sơ kiểm tra, nên xem trước: ${r.findings[0]?.item ?? 'không có lỗi'}.`, `According to the record, check this first: ${r.findings[0]?.item ?? 'nothing'}.`), codes: r.findings.slice(0, 2).map((i: any) => i.code), not_about_car: /날씨/.test(question) })

/** 시험용 OpenAI 흉내. 받은 요청을 모으고, answer가 정한 답을 같은 모양으로 돌려준다 */
export async function fakeAi(port = 0) {
  const ai = {
    seen: [] as { auth: string; body: any; input: any }[], url: '', delay: 0, status: 200,
    /** 기본 답: 초안은 짧은 글, 번역은 표시를 붙인 원문 */
    answer: (input: any): unknown => (input.report ? talk(input) : input.normal ? analysis(input) : input.texts ? { texts: input.texts.map((t: any) => ({ id: t.id, text: `${input.to === 'ko' ? '번역' : 'Dịch'}: ${t.text}` })) } : { opinion: input.language === 'ko' ? '차 상태를 직접 확인했습니다. 앞 범퍼 흠집을 보고 결정하세요.' : 'Xe đã được kiểm tra trực tiếp. Nên xem kỹ vết trầy ở cản trước.' }),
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
