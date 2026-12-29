// 시험용 사이트의 데모 계정을 외우기 쉬운 주소로 바꾸고 비밀번호를 DEMO_PASSWORD에 맞춘다. 배포할 때마다 돌려도 결과가 같다.
import { cfg, checkPassword, hashPassword, one, pool, q } from './core.ts'
import { addDemoPhotos } from './demo-photos.ts'

/** 순서가 곧 번호다: 고객, 전문가, 관리자, 정비업체, 그다음은 나머지 */
export const TRIAL = ['khach2', 'chuyengia3', 'admin', 'gara1', 'khach', 'chuyengia1', 'chuyengia2', 'gara2', 'gara3', 'gara4']
export async function renameTrial(password: string) {
  const hash = await hashPassword(password)
  for (const [i, name] of TRIAL.entries()) {
    const to = `${i + 1}@mobiro.care`
    await q('UPDATE users SET email=$2 WHERE email=$1 AND is_test AND NOT EXISTS (SELECT 1 FROM users WHERE email=$2)', [`${name}@demo.care`, to])
    const u = await one('SELECT id,password_hash FROM users WHERE email=$1 AND is_test', [to])
    if (!u || (await checkPassword(password, u.password_hash))) continue
    await q('UPDATE users SET password_hash=$2 WHERE id=$1', [u.id, hash])
    await q('UPDATE sessions SET revoked_at=now() WHERE user_id=$1 AND revoked_at IS NULL', [u.id])
  }
}
if (process.argv[1]?.endsWith('trial-accounts.ts')) {
  if (!cfg.accessCode || !process.env.DEMO_PASSWORD) throw new Error('시험용 사이트에서만 씁니다')
  await renameTrial(process.env.DEMO_PASSWORD)
  await addDemoPhotos()
  await pool.end()
}
