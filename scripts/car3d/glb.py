"""노드마다 재질별 면을 담은 GLB를 쓴다. 좌표는 16비트, 법선은 8비트로 줄인다(KHR_mesh_quantization)"""
import json, struct
import numpy as np

class Glb:
    def __init__(s): s.mats, s.nodes, s.meshes, s.acc, s.views, s.bin, s.count = [], [], [], [], [], b'', 0
    def mat(s, name, rgb, metal, rough, alpha=1., two=False):
        m = {'name': name, 'pbrMetallicRoughness': {'baseColorFactor': [*rgb, alpha], 'metallicFactor': metal, 'roughnessFactor': rough}}
        if alpha < 1: m['alphaMode'] = 'BLEND'
        if two: m['doubleSided'] = True
        s.mats.append(m); return len(s.mats) - 1
    def put(s, a, kind, target, **k):
        s.bin += b'\0' * (-len(s.bin) % 4); v = {'buffer': 0, 'byteOffset': len(s.bin), 'byteLength': a.nbytes, 'target': target}
        if a.ndim > 1: v['byteStride'] = a.strides[0]
        s.views.append(v); s.bin += a.tobytes(); s.acc.append({'bufferView': len(s.views) - 1, 'componentType': {'i2': 5122, 'i1': 5120, 'u2': 5123, 'u4': 5125}[a.dtype.str[1:]], 'count': len(a), 'type': kind, **k}); return len(s.acc) - 1
    K = 2.4 / 32767  # 좌표 2.4m를 32767로 줄이고 노드의 크기로 되돌린다
    def mesh(s, meshes, pivot=(0, 0, 0)):
        by = {}
        for v, t, n, m in meshes:
            if len(t): by.setdefault(m, []).append((v - np.array(pivot), t, n))
        prims = []
        for m, xs in by.items():
            k = 0; T = []
            for v, t, _ in xs: T.append(t + k); k += len(v)
            V, N, T = np.vstack([x[0] for x in xs]), np.vstack([x[2] for x in xs]), np.vstack(T)
            q = np.zeros((len(V), 4), '<i2'); q[:, :3] = np.round(V / s.K); nq = np.zeros((len(N), 4), 'i1'); nq[:, :3] = np.round(N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9) * 127)
            prims.append({'attributes': {'POSITION': s.put(q, 'VEC3', 34962, min=q[:, :3].min(0).tolist(), max=q[:, :3].max(0).tolist()), 'NORMAL': s.put(nq, 'VEC3', 34962, normalized=True)}, 'indices': s.put(T.ravel().astype('<u2' if len(V) < 65535 else '<u4'), 'SCALAR', 34963), 'material': m}); s.count += len(T)
        s.meshes.append({'primitives': prims}); return len(s.meshes) - 1
    def place(s, name, mesh, at, turn=False):
        d = {'name': name, 'mesh': mesh, 'translation': [float(x) for x in at], 'scale': [s.K] * 3}
        if turn: d['rotation'] = [0, 1, 0, 0]
        s.nodes.append(d); return d
    def node(s, name, meshes, pivot=(0, 0, 0), open=None):
        """pivot은 경첩 자리. open=(축, 라디안)이면 화면에서 여닫을 수 있다"""
        k = s.count; d = s.place(name, s.mesh(meshes, pivot), pivot); print(f'  {name} {s.count - k}')
        if open: d['extras'] = {'axis': open[0], 'angle': open[1]}
    def save(s, path):
        s.bin += b'\0' * (-len(s.bin) % 4)
        j = json.dumps({'asset': {'version': '2.0', 'generator': 'mobiro car3d'}, 'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'], 'scene': 0, 'scenes': [{'nodes': list(range(len(s.nodes)))}], 'nodes': s.nodes, 'meshes': s.meshes, 'materials': s.mats, 'accessors': s.acc, 'bufferViews': s.views, 'buffers': [{'byteLength': len(s.bin)}]}, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4)
        with open(path, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(s.bin)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(s.bin), 0x4E4942) + s.bin)
        print(path, '삼각형', s.count, '크기', round((28 + len(j) + len(s.bin)) / 1e6, 2), 'MB')
