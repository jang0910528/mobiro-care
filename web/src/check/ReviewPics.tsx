import { useState } from 'react'
import { fileUrl, useApp } from '../lib.tsx'
import { Viewer } from './Camera.tsx'

/** 후기에 붙은 사진. 누르면 전체 화면으로 본다 */
export function ReviewPics({ ids = [] }: { ids?: (string | { id: string })[] }) {
  const { t } = useApp(), [n, setN] = useState(-1), list = ids.map((x) => (typeof x === 'string' ? x : x.id))
  if (!list.length) return null
  return <><div className="rpics">{list.map((id, i) => <button key={id} type="button" aria-label={t('cv.photo_n', { n: i + 1 })} onClick={() => setN(i)}><img src={fileUrl(id)} alt="" loading="lazy" /></button>)}</div>
    {n >= 0 && <Viewer title={t('cv.photo_n', { n: n + 1 })} url={fileUrl(list[n])} n={n} all={list.length} onMove={(by) => setN(n + by)} onClose={() => setN(-1)} />}</>
}
