// 이미 활동 중인 전문가가 앱을 열 때 한 번 받는 활동 서약서. 서약하면 보던 화면으로 바로 이어진다
import { useState } from 'react'
import { api, useAction, useApp, type Row } from '../lib.tsx'
import { Agree, Btn } from '../ui.tsx'
import { leaveSafely } from './store.ts'

/** 현장 검수 중이거나 인터넷이 끊겼을 때는 일을 막지 않고 다음에 받는다 */
export const needPledge = (expert: Row | null | undefined, path: string) => expert?.pledged === false && !['rejected', 'suspended'].includes(expert.status) && !path.startsWith('/inspect/') && navigator.onLine

export function Pledge() {
  const { t, refresh } = useApp(), { busy, run } = useAction(), [v, setV] = useState<Row>({})
  return <><header className="bar phead"><b className="wordmark">MOBIRO <i>Check</i></b></header><main><div className="plgate"><h1>{t('pl.gate_h')}</h1><p>{t('pl.gate_d')}</p>
    <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api('POST', '/check/pro/pledge', { agree: true }); await refresh(); scrollTo(0, 0) }, t('pl.saved')) }}>
      <Agree docs={[{ k: 'pledge', doc: 'pro_pledge', req: true, label: t('consent.s_pro_pledge') }]} v={v} put={(o) => setV((x) => ({ ...x, ...o }))} /><Btn type="submit" className="wide" busy={busy}>{t('pl.gate_go')}</Btn></form>
    <button type="button" className="link" disabled={busy} onClick={() => leaveSafely(t).then((ok) => ok && run(async () => { await api('POST', '/auth/logout'); await refresh() }))}>{t('logout')}</button></div></main></>
}
