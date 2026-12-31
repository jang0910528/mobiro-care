// 고객이 입금할 회사 계좌를 배포할 때 한 번 등록한다. 값은 CHECK_BANK="BIN|계좌번호|예금주"로 그 배포에만 건네고 코드에 적지 않는다.
// 이미 등록된 계좌는 바꾸지 않는다(관리자 화면에서 비밀번호를 확인하고 바꾼다). 예약 받기도 켜지 않는다
import { pathToFileURL } from 'node:url'
import { BANKS } from '../shared/banks.ts'
import { audit, one, tx } from './core.ts'

export async function setBank(raw: string): Promise<string> {
  const [bin = '', account = '', name = ''] = raw.split('|').map((x) => x.trim()), bank = BANKS[bin]
  if (!bank || !/^[0-9A-Za-z]{4,19}$/.test(account) || name.length < 2 || name.length > 80) throw new Error('CHECK_BANK 형식이 맞지 않습니다')
  return tx(async (db) => {
    const now = (await one(`SELECT value FROM settings WHERE key='check_bank' FOR UPDATE`, [], db))?.value
    if (now) return `회사 계좌: 이미 ${now.bank} ****${String(now.account).slice(-4)}가 있어 그대로 둡니다`
    await db.query(`UPDATE settings SET value=$1, updated_at=now() WHERE key='check_bank'`, [JSON.stringify({ bin, bank, account, name })])
    await audit(db, null, 'settings.bank', '', { bank, last: account.slice(-4), by: 'deploy' })
    const s = (await one(`SELECT value FROM settings WHERE key='check_bank'`, [], db))!.value
    return `회사 계좌 등록: ${s.bank} ****${s.account.slice(-4)} ${s.name}`
  })
}
/** 예약 받기를 켠다. 배포할 때 CHECK_OPEN=yes를 준 그 한 번만. 관리자 화면과 같은 조건을 지킨다 */
export async function openCheck(): Promise<string> {
  return tx(async (db) => {
    const s = (await one(`SELECT (SELECT value FROM settings WHERE key='check_bank') AS bank, (SELECT count(*)::int FROM check_classes WHERE price IS NOT NULL) AS prices, (SELECT count(*)::int FROM check_experts WHERE status='approved') AS experts`, [], db))!
    if (!s.bank || !s.prices) throw new Error('예약을 받으려면 입금 계좌와 한 개 이상의 검수비가 필요합니다')
    await db.query(`UPDATE settings SET value='true', updated_at=now() WHERE key='check_open'`)
    await audit(db, null, 'settings.check_open', '', { open: true, by: 'deploy' })
    return `예약 받기를 켰습니다: 검수비 ${s.prices}개, 승인 전문가 ${s.experts}명`
  })
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.env.CHECK_BANK) console.log(await setBank(process.env.CHECK_BANK))
  if (process.env.CHECK_OPEN === 'yes') console.log(await openCheck())
  process.exit(0)
}
