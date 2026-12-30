"""공통 세단 3D 모델(web/src/check/showroom/sedan.glb)을 만든다.

    pip install numpy scipy scikit-image fast-simplification
    python3 scripts/car3d/sedan.py web/src/check/showroom/sedan.glb

밖에서 가져온 모양이 없어 이용 허락이 필요 없다. x는 앞, y는 위, z는 차의 오른쪽이고 단위는 m다.
노드 이름이 곧 검수 부위 ID(shared/showroom.ts)라서, 다른 차를 만들 때도 이름만 맞추면 화면이 그대로 쓴다.
"""
import sys
import numpy as np
from scipy.interpolate import PchipInterpolator, splprep, splev
from scipy.ndimage import map_coordinates, spline_filter
from skimage.measure import marching_cubes
from glb import Glb

AX, WY, WR = 1.275, .300, .302   # 앞뒤 축 위치, 바퀴 중심 높이, 바퀴 반지름

# ── 2차원 외곽선에서 거리장
def curve(pts, smooth=True, n=700):
    p = np.array(pts, float); q = np.vstack([p, p[:1]])
    if not smooth:
        d = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]; u = np.linspace(0, d[-1], n)
        return np.c_[np.interp(u, d, q[:, 0]), np.interp(u, d, q[:, 1])]
    tck, _ = splprep(q.T, s=0, per=1); return np.array(splev(np.linspace(0, 1, n), tck)).T
class Shape:
    """외곽선까지의 거리. 안쪽이 음수"""
    def __init__(s, pts, smooth=True, h=.01, pad=.35):
        c = curve(pts, smooth); s.lo = c.min(0) - pad; s.h = h; m = np.ceil((c.max(0) + pad - s.lo) / h).astype(int) + 1
        X, Y = np.meshgrid(*[s.lo[i] + h * np.arange(m[i]) for i in (0, 1)], indexing='ij'); P = np.c_[X.ravel(), Y.ravel()]
        a, b = c[:-1], c[1:]; ab = b - a; L = (ab ** 2).sum(1); keep = L > 1e-14; a, b, ab, L = a[keep], b[keep], ab[keep], L[keep]
        D = np.empty(len(P)); I = np.zeros(len(P), bool)
        for k in range(0, len(P), 4000):
            q = P[k:k + 4000, None]; t = np.clip(((q - a) * ab).sum(2) / L, 0, 1); D[k:k + 4000] = np.sqrt((((a + t[..., None] * ab) - q) ** 2).sum(2).min(1))
            up = (a[:, 1] > q[..., 1]) != (b[:, 1] > q[..., 1]); cx = a[:, 0] + (q[..., 1] - a[:, 1]) * ab[:, 0] / np.where(ab[:, 1] == 0, 1e-12, ab[:, 1]); I[k:k + 4000] = ((q[..., 0] < cx) & up).sum(1) % 2 == 1
        s.c = spline_filter(np.where(I, -D, D).reshape(X.shape), 2)
    def __call__(s, x, y): return map_coordinates(s.c, [(x - s.lo[0]) / s.h, (y - s.lo[1]) / s.h], order=2, prefilter=False, mode='nearest')
def table(*p):
    p = sorted(p); f = PchipInterpolator(*zip(*p)); a, b = p[0][0], p[-1][0]; return lambda x: f(np.clip(x, a, b))
def smax(a, b, k): h = np.clip(k - np.abs(a - b), 0, None) / k; return np.maximum(a, b) + h * h * k / 4
def smin(a, b, k): return -smax(-a, -b, k)
def step(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

# ── 차체: 옆모습과 폭을 겹쳐 만든 매끈한 덩어리
low = Shape([(2.06, .19), (2.145, .27), (2.18, .42), (2.175, .57), (2.15, .69), (2.075, .79), (1.90, .872), (1.58, .945), (1.2, 1.0), (.9, 1.028), (.3, 1.03), (-.5, 1.03), (-1.3, 1.05), (-1.72, 1.095), (-1.98, 1.108), (-2.115, 1.09), (-2.155, 1.0), (-2.165, .85), (-2.205, .72), (-2.24, .57), (-2.235, .40), (-2.18, .27), (-2.07, .21), (-1.5, .185), (0, .175), (1.5, .175)])
top = Shape([(1.25, .92), (1.0, 1.025), (.62, 1.225), (.30, 1.385), (.05, 1.45), (-.35, 1.478), (-.75, 1.458), (-1.08, 1.392), (-1.42, 1.25), (-1.72, 1.10), (-1.92, .98), (-1.6, .88), (-.3, .86), (.9, .86)])
low_w = table((.15, .775), (.24, .815), (.36, .838), (.5, .848), (.64, .858), (.76, .862), (.85, .855), (.93, .832), (1.0, .795), (1.06, .75), (1.12, .69))
low_x = table((2.25, .74), (2.1, .83), (1.95, .895), (1.75, .945), (1.5, .98), (1.2, .997), (.8, 1), (-1.1, 1), (-1.5, .985), (-1.8, .95), (-2.0, .90), (-2.15, .84), (-2.28, .76))
top_w = table((.85, .81), (1.0, .782), (1.1, .748), (1.2, .705), (1.3, .658), (1.4, .605), (1.5, .55))
top_x = table((1.05, .97), (.6, .99), (.2, 1), (-.6, .995), (-1.0, .96), (-1.35, .90), (-1.7, .82), (-1.9, .78))
nose = table((0, 0), (.25, .012), (.45, .042), (.6, .10), (.7, .165), (.8, .27), (.9, .40))
tail = table((0, 0), (.3, .012), (.5, .045), (.65, .11), (.75, .19), (.9, .36))
def solid(p):
    x, y, z = p[..., 0], p[..., 1], np.abs(p[..., 2])
    f, r = step(.9, 1.9, x), step(-1.3, -2.0, x)
    # 뒤로 갈수록 올라가는 옆면의 굴곡선과 바퀴 둘레의 볼륨
    line = .80 + .035 * (-x)
    side = low_w(y) * low_x(x) + .015 * np.exp(-((y - line) / .032) ** 2) * step(1.75, 1.1, x) - .016 * np.exp(-((y - line + .13) / .09) ** 2) * step(1.2, .6, x) * step(-1.5, -.9, x) + .012 * np.exp(-((y - .33) / .05) ** 2) * step(1.0, .6, x) * step(-1.0, -.6, x)
    for a in (AX, -AX):
        d = np.hypot(x - a, y - WY); side = side + .016 * np.exp(-((d - .37) / .05) ** 2)
    crown = .045 * np.clip(z / .75, 0, 1) ** 2.4 * step(.7, 1.2, x) + .03 * np.clip(z / .7, 0, 1) ** 2.4 * step(-1.5, -1.8, x)
    ridge = .010 * np.exp(-((z - .52 + .12 * (x - 1.2)) / .05) ** 2) * step(.9, 1.2, x) * step(2.05, 1.8, x)
    a = smax(low(x + nose(z) * f - tail(z) * r, y + crown - ridge), z - side, .055)
    gf, gr = step(-.1, .5, x), step(-.6, -1.2, x)
    b = smax(top(x + .20 * (z / .7) ** 2 * gf - .15 * (z / .65) ** 2 * gr, y + .045 * (z / .6) ** 2), z - top_w(y) * top_x(x), .085)
    d = smin(a, b, .03)
    for c in (AX, -AX): d = smax(d, -np.maximum(np.hypot(x - c, y - WY) - .352, .50 - z), .010)
    return d
def grad(f, p, e=1.5e-3):
    g = np.stack([f(p + np.eye(3)[i] * e) - f(p - np.eye(3)[i] * e) for i in range(3)], -1); return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-9)
def pull(f, p, n=4, level=0.):
    for _ in range(n):
        e = 1e-3; g = np.stack([f(p + np.eye(3)[i] * e) - f(p - np.eye(3)[i] * e) for i in range(3)], -1) / (2 * e)
        p = p - ((f(p) - level) / np.maximum((g ** 2).sum(-1), .2))[..., None] * g
    return p
def surface(f, lo, hi, h, level=0., keep=None):
    n = [int(np.ceil((b - a) / h)) + 1 for a, b in zip(lo, hi)]; ax = [a + h * np.arange(m) for a, m in zip(lo, n)]
    V = np.empty(n, np.float32)
    for i in range(0, n[0], 24):
        G = np.stack(np.meshgrid(ax[0][i:i + 24], ax[1], ax[2], indexing='ij'), -1); V[i:i + 24] = f(G)
    v, t, _, _ = marching_cubes(V, level, spacing=(h,) * 3); v = v + np.array(lo); t = t[:, ::-1]
    if keep:
        import fast_simplification as fs
        if len(t) > keep: v, t = fs.simplify(v.astype(np.float32), t.astype(np.int32), target_count=keep, agg=4)
        v = np.asarray(v, float); t = np.asarray(t)
    v = pull(f, v, 4, level)
    c = np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]); g = grad(f, v[t].mean(1))
    if (c * g).sum() < 0: t = t[:, ::-1]
    return v, t

# ── 면을 선 따라 자르기
def refine(v, t, fields, tol, f, level=0., band=.004):
    """자를 선 가까이의 삼각형만 잘게 나눈다"""
    for _ in range(6):
        e = np.sort(np.vstack([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), 1); u, inv = np.unique(e, axis=0, return_inverse=True); inv = inv.reshape(3, -1).T
        L = np.linalg.norm(v[u[:, 0]] - v[u[:, 1]], axis=1); near = np.zeros(len(u), bool)
        for F in fields:
            d = F(v); a, b = d[u[:, 0]], d[u[:, 1]]; near |= (a * b < 0) | (np.minimum(np.abs(a), np.abs(b)) < band)
        m = near & (L > tol)
        if not m.any(): break
        idx = np.full(len(u), -1); idx[m] = len(v) + np.arange(m.sum()); v = np.vstack([v, pull(f, v[u[m]].mean(1), 3, level)])
        k = idx[inv]; out = []
        for code in range(8):
            s = ((k >= 0) * [1, 2, 4]).sum(1) == code; a, b, c = t[s].T; x, y, z = k[s].T
            if code == 0: out.append(t[s])
            elif code == 7: out += [np.c_[a, x, z], np.c_[x, b, y], np.c_[z, y, c], np.c_[x, y, z]]
            elif code == 1: out += [np.c_[a, x, c], np.c_[x, b, c]]
            elif code == 2: out += [np.c_[a, b, y], np.c_[a, y, c]]
            elif code == 4: out += [np.c_[a, b, z], np.c_[b, c, z]]
            elif code == 3: out += [np.c_[x, b, y], np.c_[a, x, y], np.c_[a, y, c]]
            elif code == 6: out += [np.c_[z, y, c], np.c_[a, b, y], np.c_[a, y, z]]
            elif code == 5: out += [np.c_[a, x, z], np.c_[x, b, c], np.c_[x, c, z]]
        t = np.vstack(out)
    return v, t
def clip(v, t, d):
    """d<0 인 쪽만 남긴다"""
    s = d[t] < 0; n = s.sum(1); out = [t[n == 3]]; new = []; base = len(v)
    def cut(a, b):
        nonlocal base
        w = d[a] / (d[a] - d[b]); new.append(v[a] + w[:, None] * (v[b] - v[a])); r = base + np.arange(len(a)); base += len(a); return r
    for i in range(3):
        a, b, c = (t[:, (i + k) % 3] for k in range(3))
        m = (n == 1) & s[:, i]
        if m.any(): x, y = cut(a[m], b[m]), cut(a[m], c[m]); out.append(np.c_[a[m], x, y])
        m = (n == 2) & ~s[:, i]
        if m.any(): x, y = cut(b[m], a[m]), cut(c[m], a[m]); out += [np.c_[x, b[m], c[m]], np.c_[x, c[m], y]]
    return tidy(np.vstack([v] + new), np.vstack(out))
def tidy(v, t):
    if not len(t): return np.zeros((0, 3)), np.zeros((0, 3), int)
    _, i, inv = np.unique(np.round(v / 2e-5).astype(np.int64), axis=0, return_index=True, return_inverse=True); v, t = v[i], inv.reshape(-1)[t]
    t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]; u, inv = np.unique(t, return_inverse=True); return v[u], inv.reshape(-1, 3)
def flip(m): v, t = m[:2]; return v * [1, 1, -1], t[:, ::-1]
def join(*ms):
    vs, ts, n = [], [], 0
    for v, t in ms: vs.append(v); ts.append(t + n); n += len(v)
    return np.vstack(vs), np.vstack(ts)
def sew(m): return tidy(*join(m, flip(m)))

# ── 자를 선. 옆에서 본 (x,y), 앞에서 본 (z,y), 위에서 본 (x,z), 앞뒤 모서리를 편 (t,y)
X, Y, Z = (lambda p: p[:, 0]), (lambda p: p[:, 1]), (lambda p: np.abs(p[:, 2]))
def area(shape, u, w, *gates): return lambda p: np.max([shape(u(p), w(p))] + [g(p) for g in gates], axis=0)
side = lambda p: .45 - Z(p)
turn_f, turn_r = (lambda p: Z(p) + .8 * (2.1 - X(p))), (lambda p: Z(p) + .8 * (2.15 + X(p)))
def oval(cx, cy, r): return lambda p: np.maximum(np.hypot(X(p) - cx, Y(p) - cy) - r, side(p))
R = {
    'windshield': area(Shape([(-.5, 1.055), (.3, 1.058), (.60, 1.065), (.672, 1.09), (.64, 1.17), (.572, 1.32), (.535, 1.378), (.47, 1.393), (.25, 1.408), (-.5, 1.41)], False), Z, Y, lambda p: .05 - X(p), lambda p: X(p) - 1.05),
    'rear_glass': area(Shape([(-.5, 1.145), (.3, 1.145), (.53, 1.155), (.565, 1.18), (.52, 1.30), (.475, 1.365), (.42, 1.378), (-.5, 1.392)], False), Z, Y, lambda p: X(p) + .95),
    'door_f': area(Shape([(.79, .30)] + [(.79 + .05 * np.sin(np.pi * u ** .9), .30 + .70 * u) for u in np.linspace(.08, 1, 14)] + [(.745, 1.072), (.56, 1.187), (.33, 1.327), (.17, 1.392), (.05, 1.417), (-.205, 1.43), (-.17, 1.2), (-.145, 1.0), (-.135, .7), (-.135, .295)], False), X, Y, side),
    'window_f': area(Shape([(.66, 1.062), (.50, 1.172), (.32, 1.283), (.18, 1.345), (.05, 1.372), (-.135, 1.382), (-.105, 1.2), (-.085, 1.062)], False), X, Y, side),
    'door_r': area(Shape([(-.135, .295), (-.135, .7), (-.145, 1.0), (-.17, 1.2), (-.205, 1.43), (-.45, 1.432), (-.72, 1.407), (-.95, 1.35), (-1.13, 1.262), (-1.265, 1.17), (-1.262, 1.11), (-1.225, 1.02), (-1.18, .92), (-1.14, .82), (-1.095, .73), (-1.035, .645), (-.965, .56), (-.91, .47), (-.875, .38), (-.86, .30)], False), X, Y, side),
    'window_r': area(Shape([(-.205, 1.062), (-.225, 1.2), (-.25, 1.382), (-.45, 1.384), (-.70, 1.362), (-.90, 1.312), (-.955, 1.286), (-.925, 1.075)], False), X, Y, side),
    'quarter': area(Shape([(-.962, 1.077), (-.99, 1.268), (-1.09, 1.212), (-1.20, 1.135), (-1.165, 1.09)], False), X, Y, side),
    'headlight': area(Shape([(.435, .672), (.50, .640), (.64, .635), (.80, .672), (.95, .735), (1.08, .812), (1.20, .915), (1.215, .935), (1.17, .932), (1.04, .895), (.88, .842), (.70, .782), (.55, .728), (.45, .688)], False), turn_f, Y, lambda p: 1.4 - X(p)),
    'grille_top': area(Shape([(-.5, .612), (.10, .612), (.24, .624), (.415, .650), (.43, .668), (.425, .705), (.22, .688), (-.5, .688)], False), Z, Y, lambda p: 1.7 - X(p)),
    'grille': area(Shape([(-.5, .225), (.47, .225), (.525, .245), (.49, .30), (.43, .385), (.455, .45), (.525, .525), (.50, .552), (.30, .548), (-.5, .548)], False), Z, Y, lambda p: 1.7 - X(p)),
    'fog': area(Shape([(.625, .27), (.70, .265), (.742, .30), (.738, .43), (.70, .50), (.61, .505), (.60, .48), (.655, .41)], False), Z, Y, lambda p: 1.55 - X(p)),
    'taillight': area(Shape([(.46, .805), (.46, .925), (.64, .955), (.80, .985), (.98, 1.018), (1.10, 1.022), (1.05, .955), (.93, .875), (.78, .815), (.62, .795)], False), turn_r, Y, lambda p: X(p) + 1.6),
    'hood': area(Shape([(1.045, -.5), (1.045, 0), (1.03, .25), (.985, .48), (.925, .64), (.955, .692), (1.15, .700), (1.45, .690), (1.7, .672), (1.9, .625), (2.3, .5), (2.3, -.5)], False), X, Z, lambda p: .765 - Y(p)),
    'trunk': area(Shape([(-1.735, -.5), (-1.735, 0), (-1.725, .4), (-1.70, .575), (-1.73, .612), (-2.0, .60), (-2.10, .56), (-2.4, .54), (-2.4, -.5)], False), X, Z, lambda p: .668 - Y(p), lambda p: X(p) + 1.5),
    'front_bumper': area(Shape([(1.575, .05), (1.575, .57), (1.585, .62), (1.605, .67), (1.64, .715), (1.69, .75), (1.80, .82), (2.4, .82), (2.4, .05)], False), X, Y),
    'rear_bumper': area(Shape([(-1.585, .05), (-1.585, .57), (-1.595, .605), (-1.62, .635), (-1.66, .653), (-1.72, .660), (-2.5, .660), (-2.5, .05)], False), X, Y),
    'roof': area(Shape([(.17, -.5), (.17, 0), (.13, .30), (.02, .498), (-.08, .522), (-.5, .522), (-.9, .49), (-1.02, .44), (-1.06, .30), (-1.08, 0), (-1.08, -.5)], False), X, Z, lambda p: 1.36 - Y(p)),
}
GAP, TRIM = .0028, .014
parts, trims = {}, []
print('차체 면 만들기'); bv, bt = surface(solid, (-2.32, .12, -.03), (2.26, 1.52, .93), .0125, keep=22000)
bv, bt = clip(bv, bt, -bv[:, 2])          # 오른쪽 절반만 만들고 뒤집어 붙인다
bv[np.abs(bv[:, 2]) < 1e-4, 2] = 0
bv, bt = refine(bv, bt, list(R.values()), .02, solid)
bv[np.abs(bv[:, 2]) < 2e-3, 2] = 0
print('  삼각형', len(bt))
rest = (bv, bt)
def take(name, trim=0., gap=GAP):
    global rest
    f = R[name]; v, t = rest
    if trim: a = clip(v, t, f(v) + trim); w = clip(v, t, f(v)); trims.append(clip(w[0], w[1], -(f(w[0]) + trim)))
    else: a = clip(v, t, f(v) + gap)
    parts[name] = a; rest = clip(v, t, -(f(v) - (0 if trim else gap)))
for n in ('windshield', 'rear_glass'): take(n, TRIM)
for n in ('headlight', 'grille_top', 'grille', 'fog', 'taillight'): take(n)
# 문은 유리와 창틀을 함께 열도록 먼저 떼고, 그 안에서 유리를 자른다
door_trim = {}
for d, ws in (('door_f', ['window_f']), ('door_r', ['window_r', 'quarter'])):
    take(d); v, t = parts[d]; tr = []
    for w in ws:
        f = R[w]; parts[w] = clip(v, t, f(v)); v, t = clip(v, t, -f(v))
    # 창 둘레와 기둥 쪽은 검은 틀
    F = lambda p: np.maximum(np.minimum(np.min([R[w](p) for w in ws], axis=0) - .019, np.abs(X(p) + .15) - .10), 1.0485 - Y(p))
    v, t = refine(v, t, [F], .014, solid); door_trim[d] = clip(v, t, F(v)); parts[d] = clip(v, t, -F(v))
for n in ('hood', 'trunk', 'front_bumper', 'rear_bumper'): take(n)
take('roof', gap=0.)
# 바퀴 집과 바닥은 어두운 재질로
def well(p):
    d = np.minimum(np.hypot(p[:, 0] - AX, p[:, 1] - WY), np.hypot(p[:, 0] + AX, p[:, 1] - WY)); w = low_w(p[:, 1]) * low_x(p[:, 0]); return np.minimum(np.maximum(d - .358, Z(p) - w + .012), np.maximum(p[:, 1] - .235, Z(p) - w + .05))
def shade(m): v, t = refine(m[0], m[1], [well], .02, solid); return clip(v, t, -well(v)), clip(v, t, well(v))
darks = []
for n in ('front_bumper', 'rear_bumper'): parts[n], k = shade(parts[n]); darks.append(k)
lower = area(Shape([(-.5, .1), (.60, .1), (.60, .30), (.54, .37), (-.5, .385)], False), Z, Y, lambda p: X(p) + 1.8); v, t = refine(*parts['rear_bumper'], [lower], .02, solid); low_rear = clip(v, t, lower(v)); parts['rear_bumper'] = clip(v, t, -lower(v))
parts['body'], k = shade(rest); darks.append(k)

# ── 안쪽 면: 틈 사이와 문이 열린 자리에 보인다
print('안쪽 면 만들기'); IN = -.022
iv, it = surface(solid, (-2.3, .14, -.03), (2.24, 1.5, .92), .024, IN, keep=8000); iv, it = clip(iv, it, -iv[:, 2]); iv[np.abs(iv[:, 2]) < 1e-3, 2] = 0
holes = {'windshield': .0, 'rear_glass': .0, 'door_f': .035, 'door_r': .035, 'hood': .03, 'trunk': .03, 'grille': .02, 'headlight': -.004}
iv, it = refine(iv, it, [R[k] for k in holes], .022, solid, IN); iv[np.abs(iv[:, 2]) < 2e-3, 2] = 0; inner = {}
for k, w in holes.items():
    f = R[k]; inner[k] = clip(iv, it, f(iv) + .006)
    iv, it = clip(iv, it, -(f(iv) + w))
for d, ws in (('door_f', ['window_f']), ('door_r', ['window_r', 'quarter'])):
    v, t = inner[d]
    for w in ws: v, t = refine(v, t, [R[w]], .022, solid, IN); v, t = clip(v, t, -R[w](v))
    inner[d] = (v, t)

# ── 덧붙이는 부품: 둥근 상자, 바퀴, 의자
def box(p, c, s, r): q = np.abs(p - np.array(c)) - np.array(s) + r; return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r
def tilt(p, c, a): c = np.array(c); d = p - c; co, si = np.cos(a), np.sin(a); return np.stack([d[..., 0] * co + d[..., 1] * si, -d[..., 0] * si + d[..., 1] * co, d[..., 2]], -1) + c
def rod(p, a, b, r): a, b = np.array(a), np.array(b); t = np.clip(((p - a) * (b - a)).sum(-1) / ((b - a) ** 2).sum(), 0, 1); return np.linalg.norm(p - a - t[..., None] * (b - a), axis=-1) - r
def make(f, lo, hi, h, keep): v, t = surface(f, lo, hi, h, keep=keep); return v, t, grad(f, v)

g = Glb()
PAINT = g.mat('paint', (.93, .94, .95), .0, .32); GLASS = g.mat('glass', (.06, .08, .09), .0, .05, .42); BLACK = g.mat('black', (.012, .013, .015), .0, .38); MATTE = g.mat('matte', (.012, .012, .013), .0, .95, two=True)
CHROME = g.mat('chrome', (.86, .87, .88), 1., .16); LENS = g.mat('lens', (.92, .95, .97), .0, .04, .14); RED = g.mat('red', (.50, .008, .010), .0, .12); TIRE = g.mat('tire', (.016, .016, .017), .0, .86); ALLOY = g.mat('alloy', (.72, .73, .75), .9, .28)
SEAT = g.mat('seat', (.17, .165, .16), .0, .85); TRIMS = g.mat('interior', (.045, .046, .05), .0, .62); UNDER = g.mat('under', (.055, .058, .062), .1, .8, two=True); METAL = g.mat('metal', (.42, .43, .45), .85, .42); BLUE = g.mat('fluid', (.05, .22, .42), .0, .2); SILVER = g.mat('disc', (.38, .38, .39), .9, .35); SLAT = g.mat('slat', (.05, .053, .058), .2, .3); LAMP = g.mat('lamp', (.95, .97, 1.), .0, .1)
def skin(m, mat, off=0., level=0.):
    v, t = m[:2]; n = grad(solid, v); return (v + n * off, t, n, mat)
def inside(m, mat, off=0.): v, t = m; n = grad(solid, v); return (v + n * off, t[:, ::-1], -n, mat)
def both(m): return [m, (m[0] * [1, 1, -1], m[1][:, ::-1], m[2] * [1, 1, -1], m[3])]

# 바깥 판
g.node('body', both(skin(parts['body'], PAINT)))
g.node('roof', both(skin(parts['roof'], PAINT)))
g.node('trim', sum([both(skin(m, BLACK)) for m in trims], []) + both(inside((iv, it), MATTE)))
g.node('floor', sum([both(skin(m, UNDER)) for m in darks], []))
g.node('windshield', both(skin(parts['windshield'], GLASS))); g.node('rear_glass', both(skin(parts['rear_glass'], GLASS)))
print('앞뒤 꾸미기')
def bars(m, k, on):
    v, t = m; F = lambda p: np.maximum(np.abs(((p[:, 1] - .225) / k) % 1 - .5) - on, -1) * k; v, t = refine(v, t, [F], .016, solid, band=.002); return clip(v, t, F(v))
def holder(c, w): return lambda p: box(p, c, (.008, .058, w), .006)
nose_x = lambda y, z: pull(solid, np.array([[2.15, y, z]]), 8)[0]
plate = nose_x(.455, 0)[0]
def at(y, z, x): return pull(solid, np.array([[x, y, z]], float), 12)[0]
fl = at(.335, .688, 1.95)
fc = fl - grad(solid, fl[None])[0] * .040
fog = make(lambda p: np.linalg.norm(p - fc, axis=-1) - .032, fc - .05, fc + .05, .005, 700)
g.node('front_bumper', both(skin(parts['front_bumper'], PAINT)) + both(skin(parts['grille'], MATTE, -.035)) + both(skin(bars(parts['grille'], .054, .27), SLAT, -.006)) + both(skin(parts['grille_top'], MATTE, -.018)) + both(skin(bars(parts['grille_top'], .036, .30), SLAT, -.003)) + both(skin(parts['fog'], BLACK, -.022))
    + both((*fog, LAMP)) + [(*make(holder((plate + .004, .44, 0), .165), (plate - .03, .37, -.18), (plate + .03, .51, .18), .006, 900), BLACK)])
em = at(.655, 0, 2.15)
g.node('badge', [(*make(lambda p: smax(np.sqrt((np.hypot((p[..., 1] - em[1]) * 1.35, p[..., 2]) - .046) ** 2 + (p[..., 0] - em[0] - .004) ** 2) - .006, -1 - p[..., 0], .01), em - [.02, .06, .07], em + [.03, .06, .07], .004, 1600), CHROME)])
# 전조등: 어두운 바닥, 둥근 렌즈 두 개, 투명한 덮개
lamps = []
for y, z, x, q in ((.692, .545, 2.0, .030), (.738, .660, 1.9, .036)):
    p0 = at(y, z, x); n0 = grad(solid, p0[None])[0] * .5 + np.array([.5, 0, .05]); n0 /= np.linalg.norm(n0); c0 = p0 - grad(solid, p0[None])[0] * .046; e = q + .03
    lamps.append((*make(lambda p: np.linalg.norm(p - c0, axis=-1) - q, c0 - e, c0 + e, .006, 700), LAMP))
    def ring(p): d = p - c0 - n0 * .010; a = d @ n0; return np.hypot(np.linalg.norm(d - a[..., None] * n0, axis=-1) - q - .006, a) - .006
    lamps.append((*make(ring, c0 - e, c0 + e, .005, 1300), CHROME))
led = area(Shape([(.47, .668), (.52, .652), (.65, .650), (.80, .688), (.94, .748), (1.06, .825), (1.055, .835), (.93, .762), (.79, .702), (.65, .665), (.53, .667)], False), turn_f, Y)
v, t = refine(*parts['headlight'], [led], .012, solid)
g.node('headlight', both(skin(parts['headlight'], BLACK, -.050)) + sum([both(m) for m in lamps], []) + both(skin(clip(v, t, led(v)), LAMP, -.012)) + both(skin(parts['headlight'], LENS)))
strip = area(Shape([(.4, .845), (.62, .845), (.80, .868), (.93, .915), (.90, .93), (.76, .895), (.62, .876), (.4, .876)], False), turn_r, Y); v, t = refine(*parts['taillight'], [strip], .012, solid)
g.node('taillight', both(skin(clip(v, t, -strip(v)), RED)) + both(skin(clip(v, t, strip(v)), LAMP)))
g.node('rear_bumper', both(skin(parts['rear_bumper'], PAINT)) + both(skin(low_rear, BLACK, -.008)))

# 여닫는 판. 노드의 원점이 경첩이다
g.node('hood', both(skin(parts['hood'], PAINT)) + both(inside(inner['hood'], MATTE, .007)), pivot=(1.02, .985, 0), open=('z', 1.02))
tp = [(*make(lambda p: box(p, (-2.172, .765, 0), (.010, .06, .175), .006), (-2.2, .69, -.2), (-2.14, .84, .2), .006, 900), BLACK), (*make(lambda p: box(p, (-2.168, .872, 0), (.012, .013, .30), .008), (-2.2, .84, -.33), (-2.13, .90, .33), .007, 900), CHROME)]
g.node('trunk', both(skin(parts['trunk'], PAINT)) + both(inside(inner['trunk'], MATTE, .007)) + tp, pivot=(-1.72, 1.085, 0), open=('z', -1.15))
def handle(x, y):
    w = at(y, .9, x)[2]; f = lambda p: smin(box(p, (x, y, w + .022), (.092, .017, .011), .011), np.minimum(box(p, (x - .07, y, w + .008), (.014, .012, .018), .008), box(p, (x + .07, y, w + .008), (.014, .012, .018), .008)), .012)
    return (*make(f, (x - .11, y - .03, w - .03), (x + .11, y + .03, w + .05), .005, 1300), CHROME)
for d, ws, hx, hy, px in (('door_f', ['window_f'], -.03, .865, .83), ('door_r', ['window_r', 'quarter'], -1.02, .895, -.15)):
    wz = at(.6, .9, px)[2] - .02
    panel = make(lambda p, a=(.33 if d == 'door_f' else -.60), n=(.36 if d == 'door_f' else .34): smax(box(p, (a, .66, .775), (n, .30, .03), .025), -box(p, (a, .74, .74), (n * .7, .05, .03), .02), .02), ((-.1 if d == 'door_f' else -1.0), .3, .70), ((.75 if d == 'door_f' else -.2), 1.0, .83), .018, 1800)
    kit = [skin(parts[d], PAINT), skin(door_trim[d], BLACK), inside(inner[d], TRIMS, .007), handle(hx, hy), (*panel, TRIMS)] + [skin(parts[w], GLASS) for w in ws]
    if d == 'door_f':
        mx = np.array([.60, 1.095, .90])
        kit.append((*make(lambda p: smax(smax(box(p, mx, (.07, .062, .112), .055), -(p[..., 0] - .555), .008), 1.068 - p[..., 1], .006), mx - [.1, .09, .13], mx + [.1, .09, .13], .010, 2200), PAINT))
        kit.append((*make(lambda p: np.minimum(smax(box(p, mx, (.064, .058, .106), .052), -(p[..., 0] - .545), .008), rod(p, (.62, 1.03, .76), (.61, 1.04, .86), .020)), mx - [.1, .1, .19], mx + [.1, .09, .13], .010, 1600), BLACK))
    for s, name in ((1, 'r'), (-1, 'l')):
        g.node(f'{d[:4]}_{d[-1]}{name}', [both(m)[0 if s > 0 else 1] for m in kit], pivot=(px, .6, s * wz), open=('y', s * .98))

# 바퀴
print('바퀴와 실내')
prof = np.array([(.205, -.085), (.215, -.098), (.245, -.104), (.275, -.101), (.293, -.088), (.301, -.066), (.302, -.04), (.302, 0), (.302, .04), (.301, .066), (.293, .088), (.275, .101), (.245, .104), (.215, .098), (.205, .085)])
def lathe(pr, n=56):
    a = np.linspace(0, 2 * np.pi, n, endpoint=False); m = len(pr); v = np.stack([np.outer(np.cos(a), pr[:, 0]), np.outer(np.sin(a), pr[:, 0]), np.tile(pr[:, 1], (n, 1))], -1); d = np.gradient(pr, axis=0); d /= np.linalg.norm(d, axis=1, keepdims=True)
    nn = np.stack([np.outer(np.cos(a), d[:, 1]), np.outer(np.sin(a), d[:, 1]), np.tile(-d[:, 0], (n, 1))], -1); i, j = np.meshgrid(np.arange(n), np.arange(m - 1), indexing='ij'); q = lambda i, j: (i % n) * m + j
    t = np.vstack([np.c_[q(i, j).ravel(), q(i + 1, j).ravel(), q(i + 1, j + 1).ravel()], np.c_[q(i, j).ravel(), q(i + 1, j + 1).ravel(), q(i, j + 1).ravel()]]); return v.reshape(-1, 3), t, nn.reshape(-1, 3)
def groove(k):
    a = np.linspace(0, 2 * np.pi, 56, endpoint=False); pr = np.array([(.3026, k - .004), (.3026, k + .004)]); return lathe(pr)
def rim(p):
    x, y, z = p[..., 0], p[..., 1], p[..., 2]; r = np.hypot(x, y); a = np.arctan2(y, x)
    ring = np.hypot(np.maximum(np.abs(r - .200) - .006, 0), np.maximum(np.abs(z) - .082, 0)) - .006
    d = ring
    k = 2 * np.pi / 10; b = (a + k / 2) % k - k / 2; lean = b * r
    dish = .072 - .030 * np.clip(1 - r / .19, 0, 1) ** 1.5
    spoke = np.maximum(np.hypot(np.maximum(np.abs(lean) - (.009 + .010 * r / .2), 0), np.maximum(np.abs(z - dish + .012) - .010, 0)) - .005, r - .205)
    d = smin(d, spoke, .012); hub = np.maximum(np.hypot(np.maximum(r - .038, 0), np.maximum(np.abs(z - .035) - .022, 0)) - .006, -1)
    d = smin(d, hub, .014)
    for i in range(5): t = i * 2 * np.pi / 5 + .3; d = smax(d, -np.maximum(np.hypot(x - .028 * np.cos(t), y - .028 * np.sin(t)) - .0055, .045 - z), .002)
    return d
tire = lathe(prof); rv = make(rim, (-.225, -.225, -.10), (.225, .225, .10), .0052, 10500)
disc = lathe(np.array([(.03, .012), (.03, .022), (.135, .022), (.138, .017), (.135, .012), (.03, .012)]), 40)
cal = make(lambda p: smax(box(p, (.105, .045, .017), (.045, .06, .032), .012), -(np.hypot(p[..., 0], p[..., 1]) - .075), .01), (.04, -.04, -.03), (.17, .13, .07), .009, 700)
back = lathe(np.array([(.02, -.03), (.195, -.03)]), 40)
wheel_mesh = g.mesh([(*tire, TIRE), (*rv, ALLOY), (*disc, SILVER), (*cal, METAL), (*back, MATTE)] + [(*groove(k), MATTE) for k in (-.03, 0, .03)])
for n, x, s in (('tire_fr', AX, 1), ('tire_rr', -AX, 1), ('tire_fl', AX, -1), ('tire_rl', -AX, -1)): g.place(n, wheel_mesh, (x, WY, s * .742), s < 0)

# 실내
def seat(cx, cz, w):
    def f(p):
        d = box(tilt(p, (cx, .50, cz), .10), (cx, .50, cz), (.25, .075, w), .06)
        q = tilt(p, (cx - .24, .56, cz), .32); b = box(q, (cx - .24, .84, cz), (.065, .30, w * .94), .06)
        d = smin(d, b, .05); return np.minimum(d, box(q, (cx - .235, 1.235, cz), (.045, .075, min(w * .55, .13)), .04)) if w < .3 else d
    return f
sf = make(seat(.02, .36, .235), (-.55, .35, .08), (.36, 1.32, .64), .017, 5200)
def bench(p):
    d = np.minimum(seat(-.80, .0, .60)(p), 9)
    for z in (-.38, .38): q = tilt(p, (-1.04, .56, z), .32); d = np.minimum(d, box(q, (-1.035, 1.20, z), (.045, .065, .12), .04))
    return smax(d, -(np.abs(np.abs(p[..., 2]) - .20) - .004), .02)
rb = make(bench, (-1.42, .35, -.64), (-.5, 1.32, .64), .02, 6500)
def dash(p):
    d = box(tilt(p, (.78, .88, 0), -.12), (.80, .86, 0), (.20, .115, .70), .07)
    d = smin(d, box(p, (.62, 1.0, -.36), (.09, .035, .17), .03), .05)     # 계기판 덮개
    d = smin(d, box(p, (.52, .62, 0), (.20, .22, .105), .04), .04)
    return smin(d, box(p, (.10, .44, 0), (.42, .11, .10), .04), .04)
db = make(dash, (-.36, .28, -.75), (1.05, 1.08, .75), .02, 8000)
screen = make(lambda p: box(tilt(p, (.585, .985, 0), .16), (.585, .985, 0), (.012, .07, .125), .010), (.53, .88, -.15), (.64, 1.08, .15), .009, 900)
gauge = make(lambda p: box(tilt(p, (.535, .955, -.36), .3), (.535, .955, -.36), (.006, .04, .13), .005), (.49, .89, -.51), (.58, 1.02, -.21), .008, 700)
def wheel(p):
    q = tilt(p, (.43, .90, -.36), .42) - (.43, .90, -.36); r = np.hypot(q[..., 1], q[..., 2]); d = np.hypot(r - .175, q[..., 0]) - .0155
    d = smin(d, box(q, (.02, 0, 0), (.022, .055, .065), .02), .01); d = smin(d, box(q, (.012, 0, 0), (.008, .015, .17), .008), .012); d = smin(d, box(q, (.012, -.09, 0), (.008, .085, .014), .008), .012)
    return smin(d, rod(q, (.03, 0, 0), (.24, 0, 0), .028), .01)
sw = make(wheel, (.28, .68, -.57), (.74, 1.12, -.15), .0095, 5200)
knob = make(lambda p: np.minimum(rod(p, (.22, .54, 0), (.20, .66, 0), .010), box(p, (.20, .675, 0), (.022, .028, .020), .018)), (.12, .5, -.06), (.30, .73, .06), .008, 700)
floor = make(lambda p: box(p, (-.35, .285, 0), (1.28, .02, .73), .015), (-1.7, .24, -.78), (1.0, .33, .78), .035, 700)
wall = make(lambda p: box(p, (1.0, .64, 0), (.018, .36, .74), .012), (.95, .25, -.78), (1.05, 1.03, .78), .03, 500)
g.node('interior', [(*wall, TRIMS)] + both((*sf, SEAT)) + [(*rb, SEAT), (*db, TRIMS), (*screen, BLACK), (*gauge, BLACK), (*sw, TRIMS), (*knob, CHROME), (*floor, TRIMS)])
mir = make(lambda p: np.minimum(box(p, (.36, 1.30, 0), (.014, .032, .11), .012), rod(p, (.37, 1.31, 0), (.34, 1.38, 0), .009)), (.30, 1.25, -.13), (.42, 1.40, .13), .009, 700); g.node('mirror', [(*mir, BLACK)])

# 엔진룸, 변속기, 배터리, 하부
eng = make(lambda p: smin(box(p, (1.48, .60, .10), (.20, .20, .24), .04), box(p, (1.30, .66, .10), (.07, .10, .22), .05), .04), (1.15, .35, -.2), (1.75, .85, .4), .017, 3500)
cover = make(lambda p: smax(box(p, (1.47, .815, .10), (.185, .028, .225), .022), -(np.abs(np.abs(p[..., 2] - .10) - .10) - .006), .008), (1.25, .76, -.16), (1.70, .87, .36), .0095, 3200)
g.node('engine', [(*eng, METAL), (*cover, TRIMS), (*make(lambda p: np.maximum(np.hypot(p[..., 0] - 1.60, p[..., 2] - .24) - .026, np.abs(p[..., 1] - .855) - .016), (1.55, .82, .19), (1.65, .89, .29), .006, 500), BLACK)])
gb = make(lambda p: smin(box(p, (1.42, .50, -.30), (.15, .15, .17), .07), rod(p, (1.36, .47, -.15), (1.36, .47, -.50), .10), .05), (1.2, .3, -.62), (1.62, .7, -.08), .017, 2600); g.node('transmission', [(*gb, METAL)])
bat = make(lambda p: box(p, (1.36, .735, -.44), (.085, .085, .115), .012), (1.24, .63, -.58), (1.48, .84, -.30), .012, 900)
post = make(lambda p: np.minimum(np.maximum(np.hypot(p[..., 0] - 1.31, p[..., 2] + .51) - .012, np.abs(p[..., 1] - .828) - .014), np.maximum(np.hypot(p[..., 0] - 1.31, p[..., 2] + .37) - .012, np.abs(p[..., 1] - .828) - .014)), (1.28, .80, -.54), (1.34, .85, -.34), .005, 600)
g.node('battery', [(*bat, BLACK), (*post, RED)])
air = make(lambda p: smin(box(p, (1.66, .73, -.33), (.10, .075, .14), .03), rod(p, (1.60, .78, -.22), (1.48, .78, -.02), .036), .03), (1.45, .62, -.5), (1.8, .84, .05), .014, 1800)
rad = make(lambda p: box(p, (1.93, .55, 0), (.022, .20, .36), .012), (1.88, .33, -.4), (1.98, .77, .4), .016, 800)
res = make(lambda p: box(p, (1.62, .72, .50), (.06, .085, .05), .025), (1.54, .61, .43), (1.70, .83, .57), .012, 700)
bay = make(lambda p: smax(box(p, (1.42, .52, 0), (.44, .30, .66), .03), -box(p, (1.45, .62, 0), (.415, .34, .60), .05), .01), (.95, .18, -.70), (1.9, .86, .70), .022, 3500)
g.node('bay', [(*air, TRIMS), (*rad, METAL), (*res, BLUE), (*bay, MATTE)])
def pipes(p):
    d = np.full(p.shape[:-1], 9.); pts = [(1.25, .26, .08), (.7, .215, .12), (-.4, .215, .12), (-1.0, .24, .20), (-1.5, .25, .34), (-1.7, .25, .40)]
    for a, b in zip(pts, pts[1:]): d = smin(d, rod(p, a, b, .024), .02)
    d = smin(d, rod(p, (-1.72, .27, .26), (-1.72, .27, .54), .075), .03); return smin(d, rod(p, (.35, .215, .12), (.05, .215, .12), .045), .02)
ex = make(pipes, (-1.95, .1, -.05), (1.35, .4, .68), .016, 5000)
def frame(p):
    d = np.minimum(rod(p, (1.275, .30, -.62), (1.275, .30, .62), .022), box(p, (1.18, .235, 0), (.09, .025, .42), .02))
    for s in (-1, 1): d = np.minimum(d, box(p, (1.24, .225, s * .52), (.045, .016, .14), .012)); d = np.minimum(d, rod(p, (-.90, .27, s * .52), (-1.28, .29, s * .58), .034)); d = np.minimum(d, box(p, (0, .185, s * .60), (.85, .018, .045), .012))
    return smin(d, rod(p, (-1.12, .27, -.56), (-1.12, .27, .56), .040), .02)
fr = make(frame, (-1.4, .14, -.72), (1.4, .38, .72), .018, 6000); g.node('underbody', [(ex[0] - [0, .062, 0], ex[1], ex[2], METAL), (fr[0] - [0, .050, 0], fr[1], fr[2], TRIMS)])
tub = make(lambda p: smax(box(p, (-1.72, .70, 0), (.36, .36, .56), .04), -box(p, (-1.72, .80, 0), (.335, .42, .53), .05), .01), (-2.12, .3, -.6), (-1.32, 1.1, .6), .022, 2500); g.node('boot', [(*tub, MATTE)])
wip = lambda a, b: make(lambda p: np.minimum(rod(p, a, b, .006), rod(p, a, np.array(a) - [.0, .02, .0], .012)), np.minimum(a, b) - .03, np.maximum(a, b) + .03, .007, 500)
def on(y, z): return at(y, z, 1.0) + np.array([.012, .012, 0])
g.node('wipers', [(*wip(on(1.075, -.12), on(1.10, -.58)), BLACK), (*wip(on(1.075, .42), on(1.09, -.04)), BLACK)])
ant = make(lambda p: smax(np.linalg.norm((p - (-.92, 1.44, 0)) / [.075, .05, .016], axis=-1) * .03 - .03, 1.40 - p[..., 1], .01), (-1.02, 1.38, -.04), (-.82, 1.52, .04), .006, 700); g.node('antenna', [(*ant, PAINT)])
g.save(sys.argv[1])
