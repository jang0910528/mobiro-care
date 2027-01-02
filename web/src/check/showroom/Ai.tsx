// 실제 쇼룸의 AI 분석과 AI 차량 상담. 글은 서버가 기록과 맞는지 확인한 것만 온다
import { MessageCircle, MessageCircleMore, Rotate3d, SendHorizontal, Sparkles } from 'lucide-react'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Part } from '../../../../shared/showroom.ts'
import { api, textsIn, useAction, useApp, type Row } from '../../lib.tsx'
import { Said } from '../Report.tsx'

export type Talk = { q: string; a: string; parts: Part[] }
type Name = (p: Part) => string
type Go = (p: Part) => void

/** 분석이 아직 없으면 만들어 달라고 하고 기다린다. 오래 걸리거나 실패하면 구매 참고만 남는다 */
export function useRoomAi(id: string | undefined, ai: Row | undefined) {
  const { lang } = useApp(), [body, setBody] = useState<Row | null>(ai?.analysis ?? null), [wait, setWait] = useState(!!id && !!ai?.open && !ai.analysis && ai.status !== 'failed')
  useEffect(() => {
    if (!wait) return
    let on = true, timer = 0, n = 0
    const again = async () => {
      const r = await api('POST', `/check/bookings/${id}/analysis`, { lang }).catch(() => null)
      if (!on) return
      if (r?.body) setBody(r.body)
      if (r?.body || r?.status !== 'waiting' || ++n >= 6) setWait(false)
      else timer = window.setTimeout(again, 5000)
    }
    again(); return () => { on = false; clearTimeout(timer) }
  }, [id, lang, wait])
  return { body, wait }
}

const FIRST = ['good', 'before'], REST = ['bad', 'safe', 'after', 'deal', 'miss']
export function AiView({ body, d, sum, advice, go, name }: { body: Row; d: Row; sum: string; advice: number; go: Go; name: Name }) {
  const { t, lang } = useApp(), c = d.report.content
  const group = (k: string) => body[k]?.length > 0 && <div key={k} className={k === 'deal' ? 'pts' : 'pts ' + k}><h3>{t(`sr.ai_${k}`)}</h3><ul>{body[k].map((p: Row) => <li key={p.text}><span>{p.text}</span>{p.parts[0] && <button type="button" className="link" aria-label={`${name(p.parts[0])}, ${t('sr.in3d')}`} onClick={() => go(p.parts[0])}>{t('sr.in3d')}</button>}</li>)}</ul></div>
  return <><section className="ai"><h2><Sparkles size={24} aria-hidden /> {t('sr.ai')}</h2><small className="muted">{t('sr.ai_by')}</small><p className="advice">{t(`sr.adv_${advice}`)}</p><p>{body.lead}</p>{sum && <p>{t('sr.g_cost')} <b>{sum}</b></p>}
    {FIRST.map(group)}{REST.some((k) => body[k]?.length) && <details><summary>{t('sr.ai_open')}</summary>{REST.map(group)}</details>}<p className="small muted">{t('sr.ai_note')}</p></section>
    {c.summary && <section className="prosay"><h2><MessageCircleMore size={24} aria-hidden /> {t('cr.opinion')}</h2><Said text={c.summary} tr={textsIn(d, lang)?.summary} from={c.lang} /></section>}</>
}

/** 주고받은 말. 부위 이름은 버튼이 되어 3D로 이어진다 */
export function Talks({ talk, wait, go, name }: { talk: Talk[]; wait?: string; go: Go; name: Name }) {
  const { t } = useApp(), end = useRef<HTMLDivElement>(null)
  useEffect(() => { const e = end.current; e?.scrollTo({ top: e.scrollHeight, behavior: 'smooth' }) }, [talk.length, wait])
  const mine = (q: string): ReactNode => <p className="mine2"><span className="sr">{t('sr.you')}: </span>{q}</p>
  return <div className="talk" ref={end} role="log" aria-live="polite" tabIndex={0}>{talk.map((x, n) => <div key={n}>{mine(x.q)}<div className="reply"><Sparkles size={18} aria-hidden /><div><p className="pre">{x.a}</p>{x.parts.length > 0 && <div className="jump">{x.parts.map((p) => <button key={p} type="button" onClick={() => go(p)}><Rotate3d size={16} aria-hidden /> {name(p)}</button>)}</div>}</div></div></div>)}
    {wait && <div>{mine(wait)}<div className="reply"><Sparkles size={18} aria-hidden /><div><p className="dots">{t('sr.chat_wait')}</p></div></div></div>}</div>
}

/** 물어본 것과 남은 횟수. 부위 창의 단추도 같은 곳으로 묻는다 */
export function useTalk(id: string | undefined, chat: Row | undefined) {
  const { lang } = useApp(), { busy, run } = useAction(), [talk, setTalk] = useState<Talk[]>(chat?.talk ?? []), [left, setLeft] = useState<number>(chat?.left ?? 0), [asked, setAsked] = useState('')
  const send = useCallback(async (q: string) => {
    let ok = false; setAsked(q)
    await run(async () => { const r = await api('POST', `/check/bookings/${id}/chat`, { q, lang }); setTalk((o) => [...o, { q: r.q, a: r.a, parts: r.parts }]); setLeft(r.left); ok = true })
    setAsked(''); return ok
  }, [id, lang, run])
  return { talk, left, asked, busy, send }
}
const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
export function AskAi({ ai, go, name }: { ai: ReturnType<typeof useTalk>; go: Go; name: Name }) {
  const { t } = useApp(), [q, setQ] = useState(''), { talk, left, asked, busy, send } = ai
  const ready = KEYS.map((k) => t(`sr.q${k}`)).filter((x) => x !== asked && !talk.some((y) => y.q === x)).slice(0, talk.length || asked ? 3 : 9)
  return <section className="chat" id="chat"><h2><MessageCircle size={24} aria-hidden /> {t('sr.chat')}</h2><p className="small muted">{t('sr.chat_real')}</p>
    {(talk.length > 0 || asked) && <Talks talk={talk} wait={asked} go={go} name={name} />}
    {left > 0 ? <><div className="asks">{ready.map((x) => <button key={x} type="button" disabled={busy} onClick={() => send(x)}>{x}</button>)}</div>
      <form className="askbar" onSubmit={async (e) => { e.preventDefault(); const x = q.trim(); if (x.length > 1 && !busy && await send(x)) setQ('') }}><input value={q} onChange={(e) => setQ(e.target.value)} maxLength={300} aria-label={t('sr.chat_ph')} placeholder={t('sr.chat_ph')} enterKeyHint="send" /><button type="submit" disabled={busy || q.trim().length < 2} aria-label={t('sr.chat_send')}><SendHorizontal size={22} aria-hidden /></button></form>
      <p className="small muted asknote">{t('sr.chat_left', { n: left })}</p></> : <p className="note">{t('sr.chat_done')}</p>}
    <p className="small muted">{t('sr.chat_note')}</p></section>
}
