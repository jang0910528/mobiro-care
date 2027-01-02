// 운영자 지정(최고 관리자)과, 초대받은 사람이 비밀번호를 정하는 화면
import { useState } from 'react'
import { api, ApiError, useApi, useApp, type Row } from '../lib.tsx'
import { Btn, Form, Lang, Load, Sheet, Status } from '../ui.tsx'
import { H, secure, Table } from './ui.tsx'

type Sent = { link: string; mailed: boolean }
const ACTS: Record<string, string[]> = { active: ['stop'], invited: ['invite', 'cancel'], expired: ['invite', 'cancel'], stopped: ['resume'] }
export function Operators() {
  const { t, date, toast } = useApp()
  const q = useApi<Row[]>('/admin/operators')
  const [add, setAdd] = useState(false), [id, setId] = useState(''), [sent, setSent] = useState<Sent | null>(null)
  const o = q.data?.find((x) => x.id === id)
  const copy = () => navigator.clipboard.writeText(sent!.link).then(() => toast(t('ck.copied')), () => toast(t('ck.copy_failed'), true))
  const act = async (x: string) => { const r = await secure('POST', `/admin/operators/${id}`, { do: x }); setId(''); q.reload(); r.link ? setSent(r) : toast(t('ok.saved')) }
  return <><H title={t('op.title')}><Btn onClick={() => setAdd(true)}>{t('op.add')}</Btn></H><p className="lead">{t('op.lead')}</p>
    <Load q={q}>{(d: Row[]) => <Table><thead><tr>{['c.name', 'f.status', 'c.email', 'c.role', 'op.last', 'op.since'].map((k) => <th key={k}>{t(k)}</th>)}<th /></tr></thead><tbody>{d.map((x) => <tr key={x.id}><td>{x.name}{x.is_test && <small className="muted"> {t('test')}</small>}</td><td><Status s={x.state} ns="ops" /></td><td>{x.email}</td><td>{t(`role.${x.role}`)}</td><td>{x.last_active_at ? date(x.last_active_at, { time: true }) : '-'}</td><td>{date(x.created_at)}</td><td>{x.role === 'admin' && <button type="button" className="link" onClick={() => setId(x.id)}>{t('open_detail')}</button>}</td></tr>)}</tbody></Table>}</Load>
    <p className="muted">{t('op.super')}</p>
    {add && <Sheet title={t('op.add')} onClose={() => setAdd(false)}><p>{t('op.add_how')}</p><Form submit={t('op.send')} init={{ lang: 'vi' }} fields={[{ k: 'name', label: t('f.name'), req: true }, { k: 'email', label: t('f.email'), type: 'email', req: true, hint: t('op.email_hint') }, { k: 'lang', label: t('op.lang'), type: 'select', req: true, opts: [['vi', 'Tiếng Việt'], ['ko', '한국어']] }]} onSubmit={async (v) => { const r = await secure('POST', '/admin/operators', v); setAdd(false); q.reload(); setSent(r) }} /></Sheet>}
    {o && <Sheet title={o.name} onClose={() => setId('')}><Status s={o.state} ns="ops" /><p>{o.email}</p>{ACTS[o.state].map((x) => <section key={x + o.state} className="opact"><p>{t(`op.h_${x}`)}</p><Form submit={t(`op.a_${x}`)} fields={[]} onSubmit={() => act(x)} /></section>)}</Sheet>}
    {sent && <Sheet title={t(sent.mailed ? 'op.sent' : 'op.not_sent')} onClose={() => setSent(null)}><p>{t('op.link_how')}</p><p className="oplink"><b>{t('op.link')}</b><code>{sent.link}</code></p><Btn onClick={copy}>{t('ck.copy')}</Btn></Sheet>}</>
}
export function Join({ k, done }: { k: string; done: () => void }) {
  const { t, refresh } = useApp()
  const q = useApi<Row>('/auth/admin/invite?key=' + encodeURIComponent(k))
  return <div className="gate"><header><span className="logo">MOBIRO<span>Admin</span></span><Lang /></header><div className="panel narrow"><Load q={q}>{(d) => d.open ? <><h1>{t('op.join')}</h1><p>{t('op.join_lead', { name: d.name })}</p><p><b>{d.email}</b></p>
    <Form submit={t('op.join')} fields={[{ k: 'password', label: t('f.password'), type: 'password', req: true, auto: 'new-password', hint: t('setup.pw_hint') }, { k: 'again', label: t('setup.again'), type: 'password', req: true, auto: 'new-password' }]} onSubmit={async (v) => {
      if (v.password.length < 12) throw new ApiError('password_short', ['password'])
      if (v.password !== v.again) throw new ApiError('password_mismatch', ['again'])
      await api('POST', '/auth/admin/invite', { key: k, password: v.password }); await refresh(); done()
    }} /></> : <><p className="note warn">{t('err.invite_closed')}</p><Btn onClick={done}>{t('admin.login')}</Btn></>}</Load></div></div>
}
