// 배포할 때 메일 설정이 맞는지 Resend의 시험 주소로 한 통 보내 본다. 실패해도 배포는 막지 않는다
import { pathToFileURL } from 'node:url'
import { mailOn, sendMail } from './mail.ts'

export async function checkMail() {
  if (!mailOn()) return '메일 꺼짐'
  try { await sendMail('MOBIRO CHECK', 'delivered@resend.dev', 'MOBIRO CHECK mail check', 'ok'); return '메일 확인됨' } catch (e) { return '메일 실패: ' + (e as Error).message }
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { console.log(await checkMail()); process.exit(0) }
