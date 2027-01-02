// pdf.ts가 띄우는 작업 스레드. DB에는 접근하지 않고 받은 내용만 그린다
import PDFDocument from 'pdfkit'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import sharp from 'sharp'
import type { Block } from './pdf.ts'

const fonts = resolve(import.meta.dirname, '../fonts'), { blocks, files, code, uploads } = workerData as { blocks: Block[]; files: Record<string, string>; code: string; uploads: string }
const M = 48, W = 595.28 - M * 2, BOTTOM = 841.89 - 60
const INK = '#1d2320', MUTED = '#5f6964', RULE = '#d5dad7', TONE: Record<string, string> = { defect: '#b3261e', caution: '#8a5a00', unknown: '#5f6964', ask: '#1f49d1' }
const BAR: Record<string, string> = { ok: '#1a8540', defect: '#d92d20', caution: '#f0a92e', unknown: '#8d97ab', na: '#d5dbe8' }
/** 글꼴에 없는 글자는 네모로 나오므로 뺀다 */
const clean = (doc: any, s: string) => [...s.normalize('NFC')].filter((ch) => ch === '\n' || doc._font.font.hasGlyphForCodePoint(ch.codePointAt(0))).join('')

async function draw(): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margins: { top: M, left: M, right: M, bottom: 60 }, bufferPages: true, info: { Title: `MOBIRO CHECK ${code}`, Author: 'MOBIRO CHECK' } })
  doc.registerFont('r', join(fonts, 'Pretendard-Regular.ttf')).registerFont('b', join(fonts, 'Pretendard-Bold.ttf'))
  const parts: Buffer[] = [], done = new Promise<Buffer>((ok, no) => { doc.on('data', (b: Buffer) => parts.push(b)); doc.on('end', () => ok(Buffer.concat(parts))); doc.on('error', no) })
  const ids = blocks.flatMap((b) => (b.kind === 'photos' ? b.ids : [])), px = ids.length > 40 ? 480 : 760
  const kinds = blocks.map((b) => b.kind)
  const room = (h: number) => { if (doc.y + h > BOTTOM) doc.addPage() }
  const write = (s: string, o: { bold?: boolean; size?: number; color?: string; x?: number; w?: number; gap?: number } = {}) => {
    doc.font(o.bold ? 'b' : 'r').fontSize(o.size ?? 10).fillColor(o.color ?? INK)
    doc.text(clean(doc, s), o.x ?? M, doc.y, { width: o.w ?? W, lineGap: 2.5 })
    doc.y += o.gap ?? 4
  }
  /** 왼쪽 이름과 오른쪽 결과를 같은 줄에 */
  const pair = (a: string, b: string, o: { bold?: boolean; color?: string; left: number }) => {
    const size = (s: string, w: number, bold?: boolean) => { doc.font(bold ? 'b' : 'r').fontSize(10); return doc.heightOfString(clean(doc, s), { width: w, lineGap: 2.5 }) }
    const rw = W - o.left - 12, h = Math.max(size(a, o.left, o.bold), size(b, rw))
    room(h + 4)
    const y = doc.y
    write(a, { bold: o.bold, w: o.left }); doc.y = y
    write(b, { color: o.color, x: M + o.left + 12, w: rw }); doc.y = y + h + 4
  }
  for (const [n, b] of blocks.entries()) {
    if (b.kind === 'title') write(b.text, { bold: true, size: 20, gap: 2 })
    else if (b.kind === 'head') { room({ sign: 200, table: 130 }[kinds[n + 1] as string] ?? 70); doc.y += 12; doc.moveTo(M, doc.y).lineTo(M + W, doc.y).lineWidth(0.7).strokeColor(RULE).stroke(); doc.y += 10; write(b.text, { bold: true, size: 13, gap: 6 }) }
    else if (b.kind === 'strong') { room(20); doc.y += 4; write(b.text, { bold: true }) }
    else if (b.kind === 'text') write(b.text)
    else if (b.kind === 'muted') write(b.text, { size: 9, color: MUTED })
    else if (b.kind === 'grade') {
      room(80); doc.y += 8
      const y = doc.y
      doc.circle(M + 30, y + 30, 29).lineWidth(4).strokeColor('#2f5df0').stroke()
      doc.font('b').fontSize(34).fillColor(INK).text(b.text, M, y + 12, { width: 60, align: 'center' })
      doc.y = y + 4; write(b.side, { bold: true, size: 15, x: M + 76, w: W - 76 }); write(b.sub, { x: M + 76, w: W - 76 })
      doc.y = Math.max(doc.y, y + 66)
    } else if (b.kind === 'item') { room(b.sub ? 46 : 22); pair(b.text, b.side, { bold: true, color: TONE[b.answer], left: W - 100 }); if (b.sub) write(b.sub, { gap: 6 }) }
    else if (b.kind === 'bar') {
      room(40)
      const sum = b.parts.reduce((n, p) => n + p.n, 0) || 1, y = doc.y + 4
      let x = M
      for (const p of b.parts) { const w = (p.n / sum) * W; doc.rect(x, y, w, 9).fill(BAR[p.answer]); x += w }
      b.parts.forEach((p, k) => { const at = M + (k * W) / b.parts.length; doc.rect(at, y + 17, 7, 7).fill(BAR[p.answer]); doc.font('r').fontSize(8.5).fillColor(INK).text(clean(doc, p.name), at + 11, y + 15, { width: W / b.parts.length - 12, height: 12, ellipsis: true }) })
      doc.y = y + 34
    }
    else if (b.kind === 'coat') {
      const max = Math.max(...b.rows.map((r) => r.high)) * 1.04, left = 120, w = 240
      room(22 + b.rows.length * 17); write(b.text, { bold: true, size: 9, gap: 3 })
      for (const r of b.rows) {
        const y = doc.y, c = r.own ? '#dc8b1c' : '#5b7fc0', bar = (n: number, o: number) => doc.roundedRect(M + left, y + 2, (n / max) * w, 8, 4).fillOpacity(o).fill(c).fillOpacity(1)
        doc.roundedRect(M + left, y + 2, w, 8, 4).fill('#e6e9f0'); bar(r.high, .45); bar(r.low, 1)
        doc.font('r').fontSize(9).fillColor(INK).text(clean(doc, r.name), M, y, { width: left - 10, height: 12, ellipsis: true }); doc.font('b').fontSize(9).text(clean(doc, `${r.low === r.high ? r.low : `${r.low}~${r.high}`} µm`), M + left + w + 12, y, { width: 100, lineBreak: false })
        doc.x = M; doc.y = y + 17
      }
      doc.y += 5
    }
    else if (b.kind === 'row') pair(b.text, b.side, { left: 90 })
    else if (b.kind === 'table') {
      // 두 칸으로 나누어 짧게
      const col = (W - 24) / 2, side = 58
      room(50); doc.y += 6; write(b.text, { bold: true })
      for (let i = 0; i < b.rows.length; i += 2) {
        const two = b.rows.slice(i, i + 2)
        doc.font('r').fontSize(9)
        const h = Math.max(...two.map((x) => doc.heightOfString(clean(doc, x.name), { width: col - side, lineGap: 2.5 })))
        room(h + 3)
        const y = doc.y
        two.forEach((x, k) => { const at = M + k * (col + 24); doc.y = y; write(x.name, { size: 9, x: at, w: col - side }); doc.y = y; write(x.side, { size: 9, x: at + col - side + 6, w: side - 6, bold: !!TONE[x.answer], color: TONE[x.answer] ?? MUTED }) })
        doc.y = y + h + 3
      }
    }
    else if (b.kind === 'photos') {
      const cols = b.labels ? 3 : 4, gap = 8, w = (W - gap * (cols - 1)) / cols, h = w * 0.75, cell = h + (b.labels ? 16 : 0) + gap
      let k = 0
      const load = async (id: string) => (files[id] ? readFile(join(resolve(uploads), files[id])).then((f) => sharp(f).resize(px, px, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#fff' }).jpeg({ quality: 66 }).toBuffer()).catch(() => null) : null)
      let got: (Buffer | null)[] = []
      for (const i of b.ids.keys()) {
        // 네 장씩만 읽어 한꺼번에 메모리에 올리지 않는다
        if (i % 4 === 0) got = await Promise.all(b.ids.slice(i, i + 4).map(load))
        const img = got[i % 4]
        if (!img) continue
        if (k % cols === 0) room(cell)
        const x = M + (k % cols) * (w + gap), y = doc.y
        doc.image(img, x, y, { fit: [w, h], align: 'center', valign: 'center' })
        if (b.labels) { doc.font('r').fontSize(8.5).fillColor(MUTED).text(clean(doc, b.labels[i]), x, y + h + 3, { width: w, height: 12, ellipsis: true, align: 'center' }) }
        doc.y = ++k % cols === 0 ? y + cell : y
      }
      if (k % cols) doc.y += cell
    } else if (b.kind === 'sign') {
      room(130)
      const y = doc.y
      doc.save().translate(M, y).scale(0.55).path(b.path).lineWidth(3).lineCap('round').lineJoin('round').strokeColor(INK).stroke().restore()
      doc.y = y + 78; write(b.text, { bold: true }); write(b.sub, { size: 9, color: MUTED })
    }
  }
  const { count } = doc.bufferedPageRange()
  for (let i = 0; i < count; i++) {
    doc.switchToPage(i); doc.page.margins.bottom = 0
    doc.font('r').fontSize(8.5).fillColor(MUTED).text(`MOBIRO CHECK  ${code}`, M, 806, { width: W / 2, lineBreak: false }).text(`${i + 1} / ${count}`, M + W / 2, 806, { width: W / 2, align: 'right', lineBreak: false })
  }
  doc.end()
  return done
}
parentPort!.postMessage(await draw())
