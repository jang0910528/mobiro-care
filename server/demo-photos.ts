// 데모 전문가의 예시 사진. 시안에 있던 그림이며 실제 전문가가 아니다. 이미 사진이 있으면 건드리지 않는다.
import { readFile } from 'node:fs/promises'
import { q } from './core.ts'
import { saveImage } from './files.ts'

export async function addDemoPhotos() {
  for (const n of [1, 2, 3]) {
    const [e] = await q(`SELECT e.id,e.user_id FROM check_experts e JOIN users u ON u.id=e.user_id WHERE e.is_test AND u.is_test AND u.name=$1
      AND NOT EXISTS (SELECT 1 FROM files f WHERE f.kind='expert_photo' AND f.ref_id=e.id)`, [`Chuyên gia Demo ${n}`])
    if (!e) continue
    const f = await saveImage(await readFile(new URL(`./demo-photos/${n}.webp`, import.meta.url)))
    await q(`INSERT INTO files (owner_id,kind,ref_id,path,mime,size) VALUES ($1,'expert_photo',$2,$3,$4,$5)`, [e.user_id, e.id, f.path, f.mime, f.size])
  }
}
