// 잘로 확인을 마치고 돌아온 가입 화면의 맨 위 표시. 잘로는 이미 허용한 사람에게 동의 화면을 보이지 않아 연결됐는지 알기 어렵다
import { CircleCheck } from 'lucide-react'
import { useApp } from '../lib.tsx'

/** 잘로가 이름을 주지 않으면 name이 'Zalo'다 */
export function ZaloDone({ name, text, other }: { name: string; text: string; other: () => void }) {
  const { t } = useApp()
  return <div className="zdone" role="status"><span className="zmark" aria-hidden>Zalo</span>
    <div><span className="zok"><CircleCheck size={20} aria-hidden />{t('ck.zl_done')}</span>{name !== 'Zalo' && <b>{t('ck.zl_name', { name })}</b>}<p>{text}</p>
      <button type="button" className="link" onClick={other}>{t('cp.wel_zalo_other')}</button></div></div>
}
