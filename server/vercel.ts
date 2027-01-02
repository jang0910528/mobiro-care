// 시험용 사이트(Vercel)의 입구. 늘 켜진 서버가 없으므로 정기 작업은 요청이 올 때 1분에 한 번까지 함께 한다.
// DB 준비와 데모 데이터는 배포할 때 넣는다(deploy/vercel-build.sh).
import type { IncomingMessage, ServerResponse } from 'node:http'
import { build } from './app.ts'
import { runTranslations } from './check/ai.ts'
import { runAnalyses } from './check/analysis.ts'
import { runCheckJobs } from './check/jobs.ts'
import { runJobs } from './customer.ts'
import { keepAlive } from './keep-alive.ts'
import { pushDue } from './push.ts'

const app = await build({ logger: true })
await app.ready()
let last = 0
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const jobs = Date.now() - last > 60_000 ? (last = Date.now(), [runCheckJobs().finally(() => pushDue((e, m) => app.log.error(e, m))), runJobs(), runTranslations(), runAnalyses()].map((p) => p.catch((e) => app.log.error(e, 'job failed')))) : []
  const sent = new Promise((ok) => res.once('close', ok).once('finish', ok))
  const all = Promise.all([sent, ...jobs])
  keepAlive(all)
  app.routing(req, res)
  await all
}
