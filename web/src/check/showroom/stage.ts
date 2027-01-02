// 3D 무대. React를 모른다: 차를 띄우고, 카메라를 옮기고, 부위의 화면 위치를 알려 준다.
import {
  ACESFilmicToneMapping, BackSide, Box3, BoxGeometry, CanvasTexture, Color, DirectionalLight, Group, MathUtils, Mesh, MeshBasicMaterial, MeshPhysicalMaterial, MeshStandardMaterial,
  PCFShadowMap, PerspectiveCamera, PlaneGeometry, PointLight, PMREMGenerator, Raycaster, Scene, ShaderMaterial, ShadowMaterial, SphereGeometry, NotEqualStencilFunc, ReplaceStencilOp, SRGBColorSpace, Vector2, Vector3, WebGLRenderer, type Material, type Object3D,
} from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Part, View } from '../../../../shared/showroom.ts'

type V3 = [number, number, number]
/** 부위의 표시 자리, 바깥 방향, 볼 때의 카메라 거리와 열어 둘 판. x는 앞, y는 위, z는 차의 오른쪽 */
type Spot = { at: V3; out: V3; far?: number; open?: string[] }
export const SPOTS: Record<Part, Spot> = {
  hood: { at: [1.5, .96, 0], out: [.8, .9, -.35] }, front_bumper: { at: [2.06, .5, -.5], out: [1, .25, -.45] }, rear_bumper: { at: [-2.18, .5, -.45], out: [-1, .3, -.4] },
  door_fl: { at: [.3, .72, -.87], out: [.15, .22, -1] }, door_fr: { at: [.3, .72, .87], out: [.15, .22, 1] }, door_rl: { at: [-.6, .72, -.87], out: [-.2, .22, -1] }, door_rr: { at: [-.6, .72, .87], out: [-.2, .22, 1] },
  trunk: { at: [-1.98, 1.11, 0], out: [-1, .7, -.35] }, frame: { at: [-.15, 1.02, -.86], out: [0, .25, -1] }, roof: { at: [-.4, 1.48, 0], out: [.35, 1, -.6] }, windshield: { at: [.62, 1.24, -.1], out: [1, .7, -.35] }, glass: { at: [-.6, 1.22, -.72], out: [-.2, .4, -1] },
  headlight: { at: [1.93, .74, -.66], out: [1, .3, -.7] }, taillight: { at: [-2.08, .91, -.66], out: [-1, .3, -.7] }, mirror: { at: [.6, 1.1, -1], out: [.6, .3, -1] },
  engine: { at: [1.47, .86, .1], out: [.75, 1.15, -.3], open: ['hood'] }, transmission: { at: [1.42, .66, -.3], out: [.6, 1.2, -.5], open: ['hood'] }, battery: { at: [1.36, .85, -.44], out: [.6, 1.2, -.5], open: ['hood'] },
  tire_fl: { at: [1.275, .3, -.86], out: [.3, .12, -1] }, tire_fr: { at: [1.275, .3, .86], out: [.3, .12, 1] }, tire_rl: { at: [-1.275, .3, -.86], out: [-.3, .12, -1] }, tire_rr: { at: [-1.275, .3, .86], out: [-.3, .12, 1] },
  underbody: { at: [0, .18, -.2], out: [.35, -.75, -.8], far: 3.4 }, interior: { at: [.3, .95, -.35], out: [-.25, .3, -1], far: 1.9, open: ['door_fl'] }, aircon: { at: [.6, .92, 0], out: [-.8, .35, -.35], far: 1.05 },
}
const VIEWS: Record<View, { eye: V3; look: V3; open?: string[] }> = {
  all: { eye: [4.35, 1.7, -3.95], look: [.3, .64, -.05] }, outside: { eye: [1.2, 1.5, -5.6], look: [0, .68, 0] }, inside: { eye: [-1.0, 1.6, -2.7], look: [.3, .85, -.1], open: ['door_fl'] },
  engine: { eye: [3.5, 2.1, -1.1], look: [1.42, .72, 0], open: ['hood'] }, under: { eye: [2.6, -2.5, -2.7], look: [0, .3, 0] }, tires: { eye: [3.1, .95, -4.9], look: [0, .6, 0] }, faults: { eye: [4.35, 1.7, -3.95], look: [.3, .64, -.05] },
}
/** 올린 모델을 맞춘 값. 없으면 기본 세단이다. spots는 돌리고 크기를 맞춘 뒤의 자리(m) */
export type Fit = { turn: number; length: number; paint: string; parts: Partial<Record<Part, string>>; open: Part[]; spots: Partial<Record<Part, { at: V3; out: V3 }>> }
/** 기본 세단의 길이, 높이, 너비. 다른 차의 표시 자리와 카메라는 이 비율로 옮긴다 */
const SEDAN: V3 = [4.44, 1.49, 2.02], MID = -.026
const HINGE: Partial<Record<Part, { axis: 'y' | 'z'; angle: number }>> = { hood: { axis: 'z', angle: 1.02 }, trunk: { axis: 'z', angle: -1.15 }, door_fl: { axis: 'y', angle: -.98 }, door_rl: { axis: 'y', angle: -.98 }, door_fr: { axis: 'y', angle: .98 }, door_rr: { axis: 'y', angle: .98 } }
export type Look = { color: string; metal: number }
export const PAINTS: Record<string, Look> = { white: { color: '#eef0f1', metal: 0 }, silver: { color: '#a9adb2', metal: .55 }, gray: { color: '#565b61', metal: .5 }, black: { color: '#0b0c0e', metal: .15 }, red: { color: '#8d0f14', metal: .25 }, blue: { color: '#123a78', metal: .4 }, brown: { color: '#5a4334', metal: .4 }, green: { color: '#23402f', metal: .35 }, gold: { color: '#a88d5c', metal: .5 } }

/** 넓은 조명판이 있는 흰 스튜디오. 도장면에 비칠 모습이다 */
function studio() {
  const s = new Scene(), room = new Mesh(new SphereGeometry(20, 24, 16), new MeshBasicMaterial({ color: 0x4a5058, side: BackSide })); s.add(room)
  const lamp = (w: number, h: number, at: V3, power: number) => { const m = new Mesh(new BoxGeometry(w, h, .1), new MeshBasicMaterial({ color: new Color(power, power, power) })); m.position.set(...at); m.lookAt(0, 0, 0); s.add(m) }
  lamp(15, 4, [0, 12, 0], 5.5); lamp(13, 2.2, [0, 6, -14], 3.4); lamp(13, 2.2, [0, 6, 14], 3.4); lamp(7, 3, [15, 6, 0], 3); lamp(7, 3, [-15, 6, 0], 2.4)
  const floor = new Mesh(new PlaneGeometry(60, 60), new MeshBasicMaterial({ color: 0x8a8f96 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -4; s.add(floor)
  return s
}
/** 차 바로 아래의 부드러운 그늘 */
function underShade() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128
  const g = c.getContext('2d')!; g.filter = 'blur(9px)'; g.fillStyle = 'rgba(18,24,34,.85)'; g.beginPath(); g.roundRect(26, 24, 204, 80, 26); g.fill()
  const m = new Mesh(new PlaneGeometry(5.3, 2.75), new MeshBasicMaterial({ map: new CanvasTexture(c), transparent: true, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = .004; return m
}
export type Stage = {
  view: (v: View) => void; focus: (p: Part) => void; paint: (name: string) => void; spin: (on: boolean) => void; zoom: (by: number) => void; /** 상태별 색. mark는 고른 부위: 차는 그대로 두고 그 부위만 노랗게 칠하고 테두리를 두른다 */ tint: (levels: Map<Part, string> | null, mark?: Part | null) => void
  /** 화면 위의 표시를 차에 붙인다. 뒤에 가려진 것은 data-back이 붙는다 */
  pins: (els: Map<Part, HTMLElement>) => void; insets: (right: number, bottom: number) => void; dispose: () => void
  /** 파일 속 이름과 재질, 크기(길이·높이·너비). 관리자가 모델을 맞출 때 쓴다 */
  names: string[]; mats: string[]; size: V3
}
export async function openStage(box: HTMLElement, url: string | ArrayBuffer, on: { progress: (n: number) => void; pick: (p: Part) => void; lost: () => void; hit?: (h: { names: string[]; at: V3; out: V3 }) => void }, signal: AbortSignal, fit?: Fit | null): Promise<Stage> {
  const small = matchMedia('(max-width: 700px)').matches, calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const gl = new WebGLRenderer({ antialias: true, alpha: true, stencil: true, powerPreference: 'high-performance' })
  const bin: { dispose: () => void }[] = [gl]
  let ro: ResizeObserver | undefined, io: IntersectionObserver | undefined, orbit: OrbitControls | undefined, raf = 0, dead = false
  const dispose = () => { if (dead) return; dead = true; cancelAnimationFrame(raf); ro?.disconnect(); io?.disconnect(); orbit?.dispose(); scene.traverse((o) => { const m = o as Mesh; m.geometry?.dispose(); for (const x of [m.material].flat()) if (x) { for (const v of Object.values(x)) if ((v as { isTexture?: boolean } | null)?.isTexture) (v as unknown as { dispose: () => void }).dispose(); (x as Material).dispose() } }); for (const b of bin) b.dispose(); gl.forceContextLoss(); gl.domElement.remove() }
  const scene = new Scene(), cam = new PerspectiveCamera(30, 1, .1, 60)
  try {
    gl.setPixelRatio(Math.min(devicePixelRatio, small ? 2 : 1.75)); gl.toneMapping = ACESFilmicToneMapping; gl.toneMappingExposure = 1.02; gl.outputColorSpace = SRGBColorSpace; gl.shadowMap.enabled = true; gl.shadowMap.type = PCFShadowMap; gl.shadowMap.autoUpdate = false
    const pm = new PMREMGenerator(gl), env = pm.fromScene(studio(), .025); scene.environment = env.texture; bin.push(env, pm)
    const load = async (from: string) => {
    const file = await fetch(from, { signal }); if (!file.ok) throw new Error('model ' + file.status)
    // 압축해서 받으면 길이를 알 수 없어 대략의 크기로 진행률을 보인다
    const size = file.headers.get('content-encoding') ? 4.3e6 : Number(file.headers.get('content-length')) || 4.3e6, chunks: Uint8Array[] = []; let got = 0
    for (const r = file.body!.getReader(); ;) { const { done, value } = await r.read(); if (done) break; chunks.push(value); got += value.length; on.progress(Math.min(.99, got / size)) }
    const data = new Uint8Array(got); let k = 0; for (const c of chunks) { data.set(c, k); k += c.length }
    return data.buffer }
    const raw = (await new GLTFLoader().parseAsync(typeof url === 'string' ? await load(url) : url, '')).scene, car: Object3D = fit ? new Group() : raw
    if (signal.aborted) throw new DOMException('', 'AbortError')

    const skin = new MeshPhysicalMaterial({ color: PAINTS.white.color, roughness: .42, clearcoat: 1, clearcoatRoughness: .04 }), nodes = new Map<string, Object3D>()
    const mats = new Map<string, MeshStandardMaterial>(), all = new Map<string, Object3D>(), mat0 = new Set<string>(), partNode = new Map<Object3D, Part>()
    raw.traverse((o) => { const m = o as Mesh; if (o.name && o !== raw && !all.has(o.name)) all.set(o.name, o); if (!m.isMesh) { if (o.name) nodes.set(o.name, o); return }
      const mat = m.material as MeshStandardMaterial, clear = mat.transparent; if (mat.name) mat0.add(mat.name); if (mat.name && mat.name === (fit ? fit.paint : 'paint')) m.material = skin; else { mats.set(mat.name, mat); if (clear) { mat.depthWrite = false; m.renderOrder = 2 } }
      m.castShadow = !clear; m.receiveShadow = false })
    for (const c of car.children) nodes.set(c.name, c)
    const spots: Record<Part, Spot> = { ...SPOTS }, shade = underShade(); let size: V3 = SEDAN, big = 1
    if (fit) {
      // 앞을 맞추고, 길이를 실제에 맞추고, 바닥 가운데에 놓는다
      const inner = new Group(), wrap = new Group(); inner.add(raw); inner.rotation.y = MathUtils.degToRad(fit.turn); wrap.add(inner); wrap.updateMatrixWorld(true)
      const b = new Box3().setFromObject(wrap), d = b.getSize(new Vector3()), c = b.getCenter(new Vector3()); if (!(d.x > 0 && Number.isFinite(d.x))) throw new Error('model empty')
      const k = fit.length / d.x; wrap.scale.setScalar(k); wrap.position.set(-c.x * k, -b.min.y * k, -c.z * k); car.add(wrap); car.updateMatrixWorld(true); size = [fit.length, d.y * k, d.z * k]; big = Math.max(size[0] / SEDAN[0], size[1] / SEDAN[1])
      shade.scale.set(size[0] / SEDAN[0], size[2] / SEDAN[2], 1); nodes.clear()
      for (const [p, name] of Object.entries(fit.parts) as [Part, string][]) { const o = all.get(name); if (o) partNode.set(o, p) }
      const rate: V3 = [size[0] / SEDAN[0], size[1] / SEDAN[1], size[2] / SEDAN[2]], move = (v: V3): V3 => [(v[0] - MID) * rate[0], v[1] * rate[1], v[2] * rate[2]]
      for (const p of Object.keys(SPOTS) as Part[]) {
        const s = SPOTS[p], own = fit.spots[p]; spots[p] = { ...s, at: move(s.at), far: (s.far ?? 2.5) * big }; if (own) { spots[p] = { ...spots[p], ...own }; continue }
        const o = [...partNode].find(([, x]) => x === p)?.[0]; if (!o) continue
        const e = new Box3().setFromObject(o), m = e.getCenter(new Vector3()), at: V3 = [m.x, m.y, m.z], i = s.out.reduce((n, v, j) => (Math.abs(v) > Math.abs(s.out[n]) ? j : n), 0); at[i] = (s.out[i] > 0 ? e.max : e.min).getComponent(i); if (at.every(Number.isFinite)) spots[p] = { ...spots[p], at }
      }
      // 판의 가장자리에 경첩을 달아 여닫는다
      for (const p of fit.open) { const o = [...partNode].find(([, x]) => x === p)?.[0], h = HINGE[p]; if (!o || !h) continue
        const e = new Box3().setFromObject(o), pin = new Group(); pin.position.set(p === 'hood' ? e.min.x : e.max.x, p === 'hood' || p === 'trunk' ? e.max.y : (e.min.y + e.max.y) / 2, p.endsWith('l') ? e.min.z : p.endsWith('r') ? e.max.z : 0); car.add(pin); pin.updateMatrixWorld(true); pin.attach(o); pin.userData = h; nodes.set(p, pin) }
    }
    scene.add(car, shade)
    const sun = new DirectionalLight(0xffffff, 1.1); sun.position.set(2.5, 7, -3.5); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.radius = 7; Object.assign(sun.shadow.camera, { left: -3.4, right: 3.4, top: 2.6, bottom: -2.6, near: 2, far: 13 }); scene.add(sun)
    const cabin = new PointLight(0xfff4e6, 1.6, 2.4); cabin.position.set(.05, 1.3, 0); scene.add(cabin)
    const ground = new Mesh(new PlaneGeometry(14, 14), new ShadowMaterial({ opacity: .12 })); ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground); gl.shadowMap.needsUpdate = true
    on.progress(1)

    // 부위를 이루는 노드. 이름이 같지 않은 부위만 적는다
    const made = (p: Part) => ({ interior: ['interior'], aircon: ['interior'], glass: ['rear_glass'], mirror: ['door_fl', 'door_fr'], frame: ['body'] } as Partial<Record<Part, string[]>>)[p] ?? [p]
    const partOf = (o: Object3D | null): Part | null => { for (; o; o = o.parent) if (fit ? partNode.has(o) : o.name in SPOTS) return fit ? partNode.get(o)! : o.name as Part; return null }

    // 카메라: 목표를 정하면 부드럽게 옮긴다
    orbit = new OrbitControls(cam, gl.domElement); Object.assign(orbit, { enableDamping: true, dampingFactor: .08, enablePan: false, minDistance: .8, maxDistance: 15 * big, autoRotateSpeed: .9, rotateSpeed: .75 }); gl.domElement.style.touchAction = 'pan-y'
    let away = 1, right = 0, bottom = 0, dirty = true, seen = true, spinning = false
    let fly: { a: Vector3; b: Vector3; ta: Vector3; tb: Vector3; t: number } | null = null
    const doors = new Map<string, { o: Object3D; axis: 'x' | 'y' | 'z'; full: number; to: number }>()
    for (const [n, o] of nodes) if (o.userData.axis) doors.set(n, { o, axis: o.userData.axis, full: o.userData.angle, to: 0 })
    const go = (eye: Vector3, look: Vector3, open: string[] = []) => {
      for (const [n, d] of doors) d.to = open.includes(n) ? d.full : 0
      fly = { a: cam.position.clone(), b: eye, ta: orbit!.target.clone(), tb: look, t: calm ? 1 : 0 }; dirty = true
    }
    // 세로로 긴 화면에서는 차가 잘리지 않게 물러선다
    const back = (eye: V3, look: V3) => { const l = new Vector3(...look), e = new Vector3(...eye).sub(l); return l.clone().add(e.multiplyScalar(Math.min(1.35, Math.max(1, away * .8)))) }
    // 차 전체가 들어오는 거리. 차를 감싼 상자의 여덟 모서리가 모두 화면 안에 들게 한다
    const whole = (out: Vector3, look: Vector3) => {
      const d = out.clone().normalize(), x = new Vector3(0, 1, 0).cross(d).normalize(), y = d.clone().cross(x), tan = Math.tan(MathUtils.degToRad(cam.fov / 2)) * 1.08, w = box.clientWidth || 1, h = box.clientHeight || 1
      const tx = tan * Math.max(120, w - right) / h, ty = tan * Math.max(120, h - bottom) / h; let far = 1
      for (const i of [-.5, .5]) for (const j of [0, 1]) for (const k of [-.5, .5]) { const c = new Vector3(i * size[0] + (fit ? 0 : MID), j * size[1], k * size[2]).sub(look), z = c.dot(d); far = Math.max(far, z + Math.abs(c.dot(x)) / tx, z + Math.abs(c.dot(y)) / ty) }
      return look.clone().add(d.multiplyScalar(far))
    }
    const mid = () => new Vector3(0, size[1] * .44, 0), CLOSE: (View | Part)[] = ['inside', 'engine', 'interior', 'aircon']
    let now: View | Part = 'all'
    const show = (n: View | Part) => {
      now = n
      // 차 안과 엔진룸만 가까이 다가간다. 나머지는 그쪽으로 돌리기만 해서 차가 잘리지 않는다
      if (!CLOSE.includes(n)) { const v = VIEWS[n as View], s = spots[n as Part], look = mid(); go(whole(v ? new Vector3(...v.eye).sub(new Vector3(...v.look)) : new Vector3(...s.out), look), look, v ? v.open : s.open); return }
      if (n in VIEWS) { const v0 = VIEWS[n as View], v = { ...v0, eye: v0.eye.map((x) => x * big) as V3, look: [v0.look[0] * size[0] / SEDAN[0], v0.look[1] * size[1] / SEDAN[1], v0.look[2]] as V3 }; go(back(v.eye, v.look), new Vector3(...v.look), v.open) }
      else { const s = spots[n as Part], at = new Vector3(...s.at); go(at.clone().add(new Vector3(...s.out).normalize().multiplyScalar((s.far ?? 2.5) * Math.min(1.3, Math.max(1, away * .85)))), at, s.open) }
    }
    const size2 = new Vector2(), resize = () => {
      const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return
      gl.setSize(w, h); cam.aspect = w / h; const fw = Math.max(120, w - right), fh = Math.max(120, h - bottom); away = Math.max(.88, 1.42 / (fw / h) * .93, .92 * h / fh)
      if (right || bottom) cam.setViewOffset(w, h, right / 2, bottom / 2, w, h); else cam.clearViewOffset(); cam.updateProjectionMatrix(); dirty = true
    }
    cam.position.set(...VIEWS.all.eye).multiplyScalar(big); resize(); show('all'); fly!.t = 1
    ro = new ResizeObserver(() => { resize(); if (!moved) show(now) }); ro.observe(box); box.prepend(gl.domElement)
    let moved = false; orbit.addEventListener('start', () => { fly = null; moved = true }); orbit.addEventListener('change', () => { dirty = true })
    // 누르면 부위를 고른다. 돌리려고 끈 것과 구별한다
    let press: [number, number] | null = null; const ray = new Raycaster()
    gl.domElement.addEventListener('pointerdown', (e) => { press = [e.clientX, e.clientY] })
    gl.domElement.addEventListener('pointerup', (e) => { if (!press || Math.hypot(e.clientX - press[0], e.clientY - press[1]) > 6) return; const r = gl.domElement.getBoundingClientRect(); ray.setFromCamera(new Vector2((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), cam); const first = ray.intersectObject(car, true)[0], hit = partOf(first?.object ?? null); if (hit) on.pick(hit)
      if (on.hit && first) { const names: string[] = []; for (let o: Object3D | null = first.object; o && o !== raw; o = o.parent) if (o.name) names.push(o.name); const out = first.face ? first.face.normal.clone().transformDirection(first.object.matrixWorld) : new Vector3(0, 1, 0); if (out.dot(ray.ray.direction) > 0) out.negate(); const r3 = (v: Vector3): V3 => [v.x, v.y, v.z].map((x) => Math.round(x * 1000) / 1000) as V3; on.hit({ names, at: r3(first.point), out: r3(out) }) } })
    gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); if (!dead) on.lost() })
    io = new IntersectionObserver(([e]) => { seen = e.isIntersecting; dirty = true }); io.observe(box)

    let pins = new Map<Part, HTMLElement>(), last = performance.now(); const p = new Vector3(), n = new Vector3(), dir = new Vector3()
    const place = () => { gl.getSize(size2); for (const [part, el] of pins) {
      const s = spots[part]; p.set(...s.at); n.set(...s.out).normalize(); dir.copy(cam.position).sub(p).normalize(); const facing = dir.dot(n); p.project(cam)
      el.style.transform = `translate(${((p.x + 1) / 2 * size2.x).toFixed(1)}px, ${((1 - p.y) / 2 * size2.y).toFixed(1)}px)`; el.toggleAttribute('data-back', facing < .05 || p.z > 1)
      el.toggleAttribute('data-out', Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || p.z > 1) } }
    const frame = (at: number) => {
      raf = requestAnimationFrame(frame); const dt = Math.min(.05, (at - last) / 1000); last = at; if (!seen || document.hidden) return
      if (fly) {
        fly.t = Math.min(1, fly.t + dt / .95); const k = MathUtils.smootherstep(fly.t, 0, 1), t = orbit!.target.lerpVectors(fly.ta, fly.tb, k)
        // 차를 뚫고 가지 않게 두 자리 사이를 둥글게 돈다
        const a = p.copy(fly.a).sub(fly.ta), b = n.copy(fly.b).sub(fly.tb), ra = a.length(), rb = b.length(); let ya = Math.atan2(a.z, a.x), yb = Math.atan2(b.z, b.x); if (yb - ya > Math.PI) yb -= Math.PI * 2; if (ya - yb > Math.PI) yb += Math.PI * 2
        const r = MathUtils.lerp(ra, rb, k), el = MathUtils.lerp(Math.asin(a.y / ra), Math.asin(b.y / rb), k), y = MathUtils.lerp(ya, yb, k); cam.position.set(Math.cos(y) * Math.cos(el), Math.sin(el), Math.sin(y) * Math.cos(el)).multiplyScalar(r).add(t); if (fly.t === 1) fly = null; dirty = true
      }
      for (const d of doors.values()) { const v = d.o.rotation[d.axis]; if (Math.abs(v - d.to) > .001) { d.o.rotation[d.axis] = calm ? d.to : MathUtils.damp(v, d.to, 5, dt); dirty = gl.shadowMap.needsUpdate = true } }
      orbit!.autoRotate = spinning && !fly; if (orbit!.update(dt)) dirty = true
      if (!dirty) return
      dirty = false; ground.visible = cam.position.y > 0; gl.render(scene, cam); place()
    }
    raf = requestAnimationFrame(frame)

    const extra: Material[] = []; bin.push({ dispose: () => extra.forEach((m) => m.dispose()) })
    const old = new Map<Mesh, Material | Material[]>(), rims: Mesh[] = []
    return {
      names: [...all.keys()], mats: [...mat0], size,
      view: (v) => { moved = false; show(v) }, focus: (x) => { moved = false; show(x) }, dispose, spin: (o) => { spinning = o; dirty = true },
      zoom: (by) => { const d = cam.position.clone().sub(orbit!.target), l = MathUtils.clamp(d.length() * by, orbit!.minDistance, orbit!.maxDistance); moved = true; fly = { a: cam.position.clone(), b: orbit!.target.clone().add(d.setLength(l)), ta: orbit!.target.clone(), tb: orbit!.target.clone(), t: calm ? 1 : .35 } },
      paint: (name) => { const l = PAINTS[name] ?? PAINTS.white; skin.color.set(l.color); skin.metalness = l.metal; dirty = true },
      pins: (els) => { pins = els; dirty = true }, insets: (r, b) => { if (r === right && b === bottom) return; right = r; bottom = b; resize(); if (!moved) show(now) },
      tint: (levels, mark) => {
        for (const [m, x] of old) m.material = x; old.clear(); rims.splice(0).forEach((m) => m.removeFromParent()); extra.splice(0).forEach((m) => m.dispose())
        if (levels) {
          const ghost = new MeshStandardMaterial({ color: 0xb4bcc6, transparent: true, opacity: .16, depthWrite: false, roughness: .6 }); extra.push(ghost)
          const lit = new Map<string, Material>(); for (const [part, c] of levels) for (const x of fit ? [part] : made(part)) if (!lit.has(x)) { const m = new MeshStandardMaterial({ color: c, roughness: .45, emissive: c, emissiveIntensity: .28 }); extra.push(m); lit.set(x, m) }
          car.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; let top: Object3D = m; while (top.parent && top.parent !== car) top = top.parent; old.set(m, m.material); const glass = (m.material as Material).transparent; const key = fit ? partOf(m) ?? '' : top.name; m.material = lit.has(key) && !glass ? lit.get(key)! : ghost })
        }
        if (mark) {
          const own = new Set(fit ? [mark] : made(mark)), yellow = new Color('#f5b62e'), hit: Mesh[] = []
          car.traverse((o) => { const m = o as Mesh; if (!m.isMesh) return; let top: Object3D = m; while (top.parent && top.parent !== car) top = top.parent; if (own.has(fit ? partOf(m) ?? '' : top.name)) hit.push(m) })
          const made2 = new Map<Material, Material>()
          for (const m of hit) { const from = m.material as MeshStandardMaterial; let to = made2.get(from) as MeshStandardMaterial | undefined
            if (!to) { to = from.clone(); to.color.lerp(yellow, from.transparent ? .85 : .68); if (from.transparent) to.opacity = Math.max(.5, from.opacity); else if (to.emissive) { to.emissive.set('#ffb800'); to.emissiveIntensity = .3; to.emissiveMap = null } Object.assign(to, { stencilWrite: true, stencilRef: 1, stencilZPass: ReplaceStencilOp }); made2.set(from, to); extra.push(to) }
            old.set(m, from); m.material = to }
          // 테두리: 같은 모양을 몇 픽셀씩 옮겨 그리고 부위 안쪽은 비운다
          const px = 2.2, size3 = new Vector2(box.clientWidth, box.clientHeight)
          for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, rim = new ShaderMaterial({ uniforms: { off: { value: new Vector2(Math.cos(a) * px * 2, Math.sin(a) * px * 2).divide(size3) } }, vertexShader: 'uniform vec2 off; void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position.xy += off * gl_Position.w; gl_Position.z -= .0016 * gl_Position.w; }', fragmentShader: 'void main() { gl_FragColor = vec4(.91, .55, .02, 1.); }', transparent: true, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilFunc: NotEqualStencilFunc }); extra.push(rim)
            for (const m of hit) { const c = new Mesh(m.geometry, rim); c.renderOrder = 9; c.raycast = () => {}; c.userData.rim = true; m.add(c); rims.push(c) } }
        }
        car.traverse((o) => { const m = o as Mesh; if (m.isMesh) m.castShadow = !m.userData.rim && !(m.material as Material).transparent }); gl.shadowMap.needsUpdate = dirty = true
      },
    }
  } catch (e) { dispose(); throw e }
}
