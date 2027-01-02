// 전문가 한 사람의 사진을 배포할 때 한 번 바꾼다. 값은 EXPERT_PHOTO="지금 사진 id|webp(base64)"로 그 배포에만 건네고 사진을 저장소에 넣지 않는다.
// 원본은 남는다. 그 사이 본인이 사진을 바꿨으면 그대로 둔다
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { audit, one, q, tx } from './core.ts'
import { saveRaw } from './files.ts'

export async function setPhoto(raw: string): Promise<string> {
  const [id = '', data = ''] = raw.split('|'), img = Buffer.from(data, 'base64')
  if (!/^[0-9a-f-]{36}$/.test(id) || (await sharp(img).metadata().catch(() => null))?.format !== 'webp') throw new Error('EXPERT_PHOTO 형식이 맞지 않습니다')
  const path = await saveRaw(img)
  return tx(async (db) => {
    const f = await one(`SELECT f.*, u.name FROM files f JOIN check_experts e ON e.id=f.ref_id JOIN users u ON u.id=e.user_id WHERE f.kind='expert_photo' AND f.id=$1 FOR UPDATE OF e`, [id], db)
    if (!f) throw new Error('바꿀 전문가 사진이 없습니다')
    const [now] = await q(`SELECT id FROM files WHERE kind='expert_photo' AND ref_id=$1 ORDER BY created_at DESC LIMIT 1`, [f.ref_id], db)
    if (now.id !== id) return `전문가 사진: ${f.name}의 사진이 이미 바뀌어 그대로 둡니다`
    const n = await one(`INSERT INTO files (owner_id,kind,ref_id,path,mime,size) VALUES ($1,'expert_photo',$2,$3,'image/webp',$4) RETURNING id`, [f.owner_id, f.ref_id, path, img.length], db)
    await audit(db, null, 'check_expert.photo', f.ref_id, { from: id, to: n!.id, by: 'deploy' })
    return `전문가 사진을 바꿨습니다: ${f.name}`
  })
}
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) { console.log(await setPhoto(process.env.EXPERT_PHOTO ?? '')); process.exit(0) }
