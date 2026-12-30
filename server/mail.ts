// 메일 보내기(Resend). 키가 없으면 꺼지고 비밀번호 찾기 버튼도 나오지 않는다
import { cfg } from './core.ts'

export const mailOn = () => !!cfg.mail.key && !!cfg.mail.from
export async function sendMail(brand: string, to: string, subject: string, text: string) {
  const r = await fetch(cfg.mail.url, {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.mail.key}` },
    body: JSON.stringify({ from: `${brand} <${cfg.mail.from}>`, to: [to], subject, text }), signal: AbortSignal.timeout(10_000),
  })
  // 받는 사람 주소는 기록에 남기지 않는다
  if (!r.ok) throw new Error(`mail ${r.status} ${((await r.json().catch(() => ({}))) as { name?: string }).name ?? ''}`)
}
export const resetMail = (brand: string, lang: string, code: string): [string, string] => lang === 'en'
  ? [`[${brand}] Password reset code ${code}`, `Enter the code below on the screen to set a new password.\n\n${code}\n\nThe code is valid for 10 minutes. MOBIRO staff will never ask for it, so do not share it with anyone.\nIf you did not request this, you can ignore this email. Your password will not change.\n\n${brand}`]
  : lang === 'ko'
  ? [`[${brand}] 비밀번호 재설정 번호 ${code}`, `비밀번호를 다시 정하려면 화면에 아래 번호를 넣어 주세요.\n\n${code}\n\n10분 안에 넣어야 합니다. 이 번호는 모비로 직원도 묻지 않으니 다른 사람에게 알려 주지 마세요.\n요청하지 않으셨다면 이 메일을 무시하셔도 됩니다. 비밀번호는 바뀌지 않습니다.\n\n${brand}`]
  : [`[${brand}] Mã đặt lại mật khẩu ${code}`, `Nhập mã dưới đây trên màn hình để đặt lại mật khẩu.\n\n${code}\n\nMã có hiệu lực trong 10 phút. Nhân viên MOBIRO không bao giờ hỏi mã này, vui lòng không đưa cho ai.\nNếu bạn không yêu cầu, hãy bỏ qua email này. Mật khẩu của bạn không thay đổi.\n\n${brand}`]
export const inviteMail = (lang: string, link: string, days: number): [string, string] => lang === 'ko'
  ? ['[MOBIRO Admin] 운영자 초대', `모비로 관리자 화면의 운영자로 초대받으셨습니다.\n아래 링크를 열어 비밀번호를 정하면 바로 쓸 수 있습니다.\n\n${link}\n\n링크는 ${days}일 동안 한 번만 쓸 수 있습니다. 다른 사람에게 전달하지 마세요.\n모르는 초대라면 이 메일을 무시하셔도 됩니다.\n\nMOBIRO`]
  : ['[MOBIRO Admin] Lời mời làm nhân viên vận hành', `Bạn được mời vận hành trang quản trị MOBIRO.\nMở liên kết dưới đây và đặt mật khẩu để bắt đầu.\n\n${link}\n\nLiên kết dùng được một lần trong ${days} ngày. Vui lòng không chuyển cho người khác.\nNếu bạn không biết về lời mời này, hãy bỏ qua email.\n\nMOBIRO`]
