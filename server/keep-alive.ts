/** Vercel은 응답을 보내면 서버를 얼린다. 남은 작업이 끝날 때까지 기다려 달라고 알린다(@vercel/functions의 waitUntil과 같은 길) */
export function keepAlive(p: Promise<unknown>) {
  const ctx = (globalThis as Record<symbol, any>)[Symbol.for('@vercel/request-context')]
  ctx?.get?.()?.waitUntil?.(p)
}
