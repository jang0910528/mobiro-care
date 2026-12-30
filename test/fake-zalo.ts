// 시험용 가짜 Zalo. 실제 Zalo 서버는 부르지 않는다
import { createHash, createHmac } from 'node:crypto'
import { createServer } from 'node:http'

/** 로그인 화면은 묻지 않고 바로 돌려보낸다. who.id가 비면 사용자가 거절한 것으로 친다 */
export function fakeZalo(secret: string, who: { id: string; name: string; limited?: 'name' | 'all' }) {
  const codes = new Map<string, { want: string; id: string }>()
  let n = 0
  return createServer(async (req, res) => {
    const u = new URL(req.url!, 'http://zalo'), json = (b: unknown) => res.setHeader('content-type', 'application/json').end(JSON.stringify(b))
    if (u.pathname === '/v4/permission') {
      const to = new URL(u.searchParams.get('redirect_uri')!), code = 'code' + n++ // 여러 창이 함께 로그인해도 겹치지 않게
      // 브라우저 시험은 창마다 다른 계정을 쓰려고 x-zalo-id를 보낸다
      codes.set(code, { want: u.searchParams.get('code_challenge')!, id: String(req.headers['x-zalo-id'] ?? who.id) })
      if (who.id) to.searchParams.set('code', code)
      to.searchParams.set('state', u.searchParams.get('state')!)
      return res.writeHead(302, { location: to.href }).end()
    }
    if (u.pathname === '/v4/access_token') {
      let body = ''; for await (const c of req) body += c
      const b = new URLSearchParams(body), at = codes.get(b.get('code') ?? '')
      codes.delete(b.get('code') ?? '')
      if (req.headers.secret_key !== secret || !at || at.want !== createHash('sha256').update(b.get('code_verifier') ?? '').digest('base64url')) return json({ error: -14003, error_name: 'Invalid' })
      return json({ access_token: 'at-' + at.id, refresh_token: 'r', expires_in: '3600' })
    }
    const at = String(req.headers.access_token)
    if (req.headers.appsecret_proof !== createHmac('sha256', secret).update(at).digest('hex')) return json({ error: -216, message: 'Access token is invalid' })
    const named = u.searchParams.get('fields')!.includes('name')
    // 실제 Zalo는 베트남 밖의 서버가 이름을 물으면 이렇게 거절한다고 알려져 있다
    if (who.limited === 'all' || (who.limited === 'name' && named)) return json({ error: -501, message: 'Personal information is limited due to IP address not inside Vietnam' })
    json({ id: at.slice(3), ...(named && { name: who.name }), error: 0, message: 'Success' })
  })
}
if (process.argv[1]?.endsWith('fake-zalo.ts')) fakeZalo('zalo-secret', { id: '777', name: 'Thợ Zalo' }).listen(Number(process.argv[2]), '127.0.0.1')
