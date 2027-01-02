import { build } from './app.ts'
import { cfg } from './core.ts'
import { runTranslations } from './check/ai.ts'
import { runAnalyses } from './check/analysis.ts'
import { runCheckJobs } from './check/jobs.ts'
import { runJobs } from './customer.ts'
import { pushDue } from './push.ts'
import { migrate } from './migrate.ts'

await migrate()
const app = await build({ logger: true })
await app.listen({ port: cfg.port, host: '0.0.0.0' })
if (!cfg.smsUrl) app.log.warn(cfg.otpEcho ? 'SMS 미설정: 인증번호를 화면에 표시합니다(개발 전용)' : 'SMS 미설정: 전화번호 인증을 사용할 수 없습니다')
const checkTimer = setInterval(() => runCheckJobs().finally(() => pushDue((e, m) => app.log.error(e, m))).catch((e) => app.log.error(e, 'check job failed')), 60_000)
const aiTimer = setInterval(() => Promise.all([runTranslations(), runAnalyses()]).catch((e) => app.log.error(e, 'ai failed')), 60_000)
const timer = setInterval(() => runJobs().catch((e) => app.log.error(e, 'job failed')), 60_000)
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { clearInterval(timer); clearInterval(checkTimer); clearInterval(aiTimer); app.close().then(() => process.exit(0)) })
