// 최고 관리자 생성: ADMIN_EMAIL=... ADMIN_PASSWORD=... npm run admin:create
import { hashPassword, one, pool, q } from './core.ts'
const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env
if (!email || !password || password.length < 12) {
  console.error('ADMIN_EMAIL과 12자 이상의 ADMIN_PASSWORD 환경변수가 필요합니다.')
  process.exit(1)
}
if (await one(`SELECT 1 FROM users WHERE email=$1 AND role='super_admin'`, [email.toLowerCase()])) {
  console.log('이미 있는 관리자입니다')
  process.exit(0)
}
await q(`INSERT INTO users (email,password_hash,name,lang,role) VALUES ($1,$2,'Super admin','ko','super_admin')`, [email.toLowerCase(), await hashPassword(password)])
console.log('관리자를 만들었습니다')
await pool.end()
