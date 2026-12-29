"""Builds the starting head (src/data/head.json) from MakeHuman's CC0 base mesh.

No EA files are involved: the shape is MakeHuman's `base.obj` plus its CC0 morph
targets, blended towards a stylised young adult face, with its own UV layout.
Usage: python3 tools/buildHead.py <folder with base.obj and *.target files>
Get them from github.com/makehumancommunity/makehuman (makehuman/data/3dobjs, data/targets).
"""
import base64, json, sys
from pathlib import Path
import numpy as np
import scipy.sparse as sp
import scipy.sparse.linalg as sla
import trimesh
from scipy.sparse.csgraph import connected_components

SRC = Path(sys.argv[1])
OUT = Path(__file__).resolve().parent.parent / 'src/data/head.json'
W, H = 1024, 2048

# ---- Shape: morph target -> strength ---------------------------------------------------
MORPHS = {
    'caucasian-female-young': 0.4, 'african-female-young': 0.25, 'asian-female-young': 0.35,
    'universal-female-young-averagemuscle-averageweight': 1,
    'r-eye-scale-incr': 0.75, 'l-eye-scale-incr': 0.75,
    'r-eye-height2-incr': 0.12, 'l-eye-height2-incr': 0.12,
    'r-eye-height3-incr': 0, 'l-eye-height3-incr': 0,
    'nose-scale-vert-decr': 0.2, 'nose-width1-decr': 0.35, 'nose-width2-decr': 0.45, 'nose-width3-decr': 0.7,
    'nose-point-up': 0.6, 'nose-volume-decr': 0.35,
    'mouth-scale-vert-incr': 0.1, 'mouth-upperlip-volume-incr': 0.4, 'mouth-lowerlip-volume-incr': 0.35,
    'head-oval': 0.3, 'chin-width-decr': 0.35, 'chin-height-decr': 0, 'chin-prominent-decr': 0,
    'l-cheek-volume-incr': 0, 'r-cheek-volume-incr': 0, 'l-cheek-bones-incr': 0.55, 'r-cheek-bones-incr': 0.55,
    'neck-scale-horiz-decr': 0.4, 'neck-scale-depth-decr': 0.3,
}
V, groups, g = [], {}, None
for line in open(SRC / 'base.obj'):
    p = line.split()
    if not p: continue
    if p[0] == 'v': V.append([float(x) for x in p[1:4]])
    elif p[0] == 'g': g = p[1]
    elif p[0] == 'f': groups.setdefault(g, []).append([int(x.split('/')[0]) - 1 for x in p[1:]])
V = np.array(V)

def target(name):
    d = np.zeros_like(V)
    for line in open(SRC / f'{name}.target'):
        if line.startswith('#') or not line.strip(): continue
        i, x, y, z = line.split()
        d[int(i)] = [float(x), float(y), float(z)]
    return d
for name, k in MORPHS.items(): V += k * target(name)
lipness = np.linalg.norm(target('mouth-upperlip-volume-incr'), axis=1)
lipness = np.maximum(lipness / lipness.max(), (lambda a: a / a.max())(np.linalg.norm(target('mouth-lowerlip-volume-incr'), axis=1)))

# ---- Eyeballs: fit a sphere to each helper ------------------------------------------------
def sphere(name):
    P = V[np.unique(groups[name])]
    A = np.c_[2 * P, np.ones(len(P))]
    s = np.linalg.lstsq(A, (P ** 2).sum(1), rcond=None)[0]
    return s[:3], float(np.sqrt(s[3] + (s[:3] ** 2).sum()))
(cl, rl), (cr, rr) = sphere('helper-l-eye'), sphere('helper-r-eye')
eye_c, eye_r = (cl + cr * [-1, 1, 1]) / 2, (rl + rr) / 2
print('eye', eye_c, eye_r)

# ---- Keep the head's outer skin ------------------------------------------------------------
Q = np.array(groups['body'])
top = V[np.unique(Q)][:, 1].max()
chin = eye_c[1] - 1.05
cen = V[Q].mean(1)
CUT = chin - 0.12
Q = Q[(cen[:, 1] > CUT) & (np.abs(cen[:, 0]) < 0.95)]
# a face is skin if light from somewhere outside reaches it; the mouth, sockets and nostrils drop out
F = np.r_[Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]]
m = trimesh.Trimesh(V, F, process=False)
c, n = V[Q].mean(1), np.cross(V[Q[:, 2]] - V[Q[:, 0]], V[Q[:, 3]] - V[Q[:, 1]])
n /= np.linalg.norm(n, axis=1, keepdims=True)
rng = np.random.default_rng(1)
dirs = rng.normal(size=(160, 3)); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
eyes = [trimesh.creation.icosphere(3, eye_r) for _ in 'lr']
eyes[0].apply_translation(eye_c); eyes[1].apply_translation(eye_c * [-1, 1, 1])
solid = trimesh.util.concatenate([m, *eyes])
open_ = np.zeros(len(Q)); tried = np.zeros(len(Q))
for d in dirs:
    f = n @ d > 0.05
    hit = solid.ray.intersects_any(c[f] + n[f] * 2e-3, np.repeat(d[None], f.sum(), 0))
    open_[f] += ~hit; tried[f] += 1
seen = open_ / np.maximum(tried, 1)
# Only sizeable hidden patches are cavities (mouth, sockets); small ones are ray misses or creases.
hidden = np.where(seen <= 0.06)[0]
share = {}
for k_, f in enumerate(hidden):
    for a in range(4): share.setdefault(tuple(sorted((Q[f, a], Q[f, (a + 1) % 4]))), []).append(k_)
pairs = np.array([v for v in share.values() if len(v) == 2])
_, lab = connected_components(sp.coo_matrix((np.ones(len(pairs)), pairs.T), (len(hidden),) * 2), directed=False)
size = np.bincount(lab)
print('hidden patches', sorted(size)[-8:])
Q = np.delete(Q, hidden[size[lab] >= 30], 0)
# largest connected piece, then symmetric
def biggest(Q):
    n_ = len(V)
    e = np.r_[Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]]]
    _, lab = connected_components(sp.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), (n_, n_)), directed=False)
    l = lab[Q[:, 0]]
    return Q[l == np.bincount(l).argmax()]
Q = biggest(Q)
used, inv = np.unique(Q, return_inverse=True)
Q = inv.reshape(Q.shape); P = V[used]; lip = lipness[used]
from scipy.spatial import cKDTree
dist, mir = cKDTree(P).query(P * [-1, 1, 1])
print('verts', len(P), 'quads', len(Q), 'worst mirror gap', dist.max())
P = (P + P[mir] * [-1, 1, 1]) / 2
P[np.abs(P[:, 0]) < 1e-4, 0] = 0

# A clean, level edge at the bottom of the neck.
ed = np.sort(np.r_[Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]], 1)
ed, n_ = np.unique(ed, axis=0, return_counts=True)
low = np.unique(ed[n_ == 1]); low = low[P[low, 1] < chin]
P[low, 1] = CUT - 0.05

# ---- UVs: cut down the back of the head, then flatten as rigidly as possible --------------------
mid = np.abs(P[:, 0]) < 1e-3
crown = P[np.argmax(P[:, 1])]
back = mid & ((P[:, 2] < crown[2] - 0.1) )
dup = {}
T = np.r_[Q[:, [0, 1, 2]], Q[:, [0, 2, 3]]].copy()
side = P[T].mean(1)[:, 0] < 0
seam = np.where(back)[0]
end = seam[np.argmax(P[seam, 1])]  # the cut's tip stays whole
src = list(range(len(P)))
for v in seam:
    if v != end: dup[v] = len(src); src.append(v)
for t in np.where(side)[0]:
    T[t] = [dup.get(v, v) for v in T[t]]
SQ = Q.copy()
for t in np.where(P[Q].mean(1)[:, 0] < 0)[0]: SQ[t] = [dup.get(v, v) for v in Q[t]]
src = np.array(src); X = P[src]; N = len(X)
# Start from a fold-free disc (holes get a temporary centre point), then relax it to be as even as
# possible without ever folding (SLIM, symmetric Dirichlet energy).
import igl
loops = sorted(igl.boundary_loop_all(T.astype(np.int64)), key=lambda l: -np.linalg.norm(np.diff(X[l], axis=0), axis=1).sum())
XF, TF = X, T
for l in loops[1:]:
    XF = np.r_[XF, X[l].mean(0)[None]]
    TF = np.r_[TF, [[l[(k + 1) % len(l)], l[k], len(XF) - 1] for k in range(len(l))]]
M = len(XF)
L = sp.lil_matrix((M, M))
for a in range(3):
    L[TF[:, a], TF[:, (a + 1) % 3]] = 1; L[TF[:, (a + 1) % 3], TF[:, a]] = 1
rim_ = np.array(loops[0]); step = np.r_[0, np.cumsum(np.linalg.norm(np.diff(X[np.r_[rim_, rim_[0]]], axis=0), axis=1))]
t_ = step[:-1] / step[-1] * 2 * np.pi
size_ = np.sqrt(trimesh.Trimesh(X, T, process=False).area / np.pi)
known = np.c_[np.cos(t_), np.sin(t_)] * size_
free = np.setdiff1d(np.arange(M), rim_)
L = L.tocsr(); A = sp.diags(np.asarray(L.sum(1)).ravel()) - L
UV = np.zeros((M, 2)); UV[rim_] = known
UV[free] = sla.spsolve(A[free][:, free].tocsc(), -A[free][:, rim_] @ known)
UV_all = UV; UV = UV[:N]
q = UV[T]; e_ = np.linalg.det(np.stack([q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]], 1)); print('disc folds', (e_ <= 0).sum())
if (e_ < 0).mean() > 0.5: UV_all = UV_all * [-1, 1]; UV = UV_all[:N]
# Flatten with the mouth held open, or the lips would lie on top of each other and share paint.
ml = [l for l in loops[1:] if abs(X[l, 0].mean()) < 0.05 and X[l, 1].mean() < eye_c[1] - 0.35]
assert len(ml) == 1
ml = np.array(ml[0]); mc = X[ml].mean(0)
near = [X[np.unique(T[(T == v).any(1)]), 1].mean() - X[v, 1] for v in ml]
XO = XF.copy()
dm, im = cKDTree(X[ml]).query(X)
# one arc between the mouth's corners is the upper lip, the other the lower
i0, i1 = sorted((np.argmin(X[ml, 0]), np.argmax(X[ml, 0])))
arc = np.zeros(len(ml), bool); arc[i0:i1] = True
way = np.where(arc, 1, -1) * np.sign(np.mean(np.array(near)[arc]) - np.mean(np.array(near)[~arc]))
lift = way * 0.04 * np.sqrt(np.clip(1 - ((X[ml, 0] - mc[0]) / np.ptp(X[ml, 0]) * 2) ** 2, 0, 1))
XO[:N, 1] += lift[im] * np.exp(-(dm / 0.09) ** 2)
hole = UV_all[N:]
UV = np.r_[UV, hole]
sl = igl.slim_precompute(np.asfortranarray(XO), np.asfortranarray(TF.astype(np.int32)), np.asfortranarray(UV), igl.SYMMETRIC_DIRICHLET,
                         np.zeros(0, np.int32), np.asfortranarray(np.zeros((0, 2))), 0.0)
UV = igl.slim_solve(sl, 80)[:N, :2]
# upright, unmirrored: forehead up, the Sim's left (+x) on the right
front_ = mid[src] & (X[:, 2] > eye_c[2])
fr = np.where(front_)[0]
up = UV[fr[np.argmax(X[fr, 1])]] - UV[fr[np.argmin(X[fr, 1])]]; up /= np.linalg.norm(up)
UV = np.c_[UV @ [up[1], -up[0]], UV @ up]
UV -= UV[front_].mean(0)
assert np.corrcoef(UV[:, 0], X[:, 0])[0, 1] > 0, 'mirrored layout'
# The front of the face gets the most texture: squeeze the sides together.
KEEP = 0.62
a_ = np.abs(UV[:, 0]); UV[:, 0] = np.sign(UV[:, 0]) * np.where(a_ < KEEP, a_, KEEP + (a_ - KEEP) * 0.45)
# mirror the layout exactly
tree = cKDTree(np.c_[X, UV[:, :1] * 0.01]); UV[:, 0] -= UV[mid[src] & ~back[src], 0].mean()
_, mm = cKDTree(np.c_[X, np.sign(UV[:, 0]) * 0.01 * back[src]]).query(np.c_[X * [-1, 1, 1], -np.sign(UV[:, 0]) * 0.01 * back[src]])
assert np.linalg.norm(X[mm] - X * [-1, 1, 1], axis=1).max() < 0.03
UV = np.c_[(UV[:, 0] - UV[mm, 0]) / 2, (UV[:, 1] + UV[mm, 1]) / 2]
q = UV[T]; det = (q[:, 1, 0] - q[:, 0, 0]) * (q[:, 2, 1] - q[:, 0, 1]) - (q[:, 2, 0] - q[:, 0, 0]) * (q[:, 1, 1] - q[:, 0, 1])
print('folded triangles', (det <= 0).sum(), 'of', len(T))
ext = UV.max(0) - UV.min(0)
px = min((W - 12) / ext[0], (H - 12) / ext[1])
print('layout px', ext * px, 'texels per unit', px)
uv = np.c_[(UV[:, 0]) * px / W + 0.5, ((UV[:, 1] - UV[:, 1].min()) * px + (H - ext[1] * px) / 2) / H]

# No two parts of the face may share texture, or painting one paints the other.
from PIL import Image, ImageDraw
front_t = np.where((np.abs(X[T].mean(1)[:, 0]) < 0.62) & (X[T].mean(1)[:, 2] > eye_c[2] - 0.35))[0]
cover = np.zeros((H, W), np.uint8)
for t in front_t:
    pts = uv[T[t]] * [W, H]; c_ = pts.mean(0)
    x0, y0 = np.floor(pts.min(0)).astype(int); x1, y1 = np.ceil(pts.max(0)).astype(int) + 1
    im_ = Image.new('L', (x1 - x0, y1 - y0)); ImageDraw.Draw(im_).polygon([tuple((c_ + (p_ - c_) * 0.8) - [x0, y0]) for p_ in pts], fill=1)
    cover[y0:y1, x0:x1] += np.array(im_)
ys, xs = np.where(cover > 1)
print('shared texels on the face', len(ys), 'of', (cover > 0).sum(), (xs.min(), xs.max(), ys.min(), ys.max()) if len(ys) else '')
print('shared rows', np.histogram(ys, bins=range(640, 1100, 40)))

# ---- Tints: lips, lash line, nostrils ------------------------------------------------------------
edges = np.sort(np.r_[Q[:, [0, 1]], Q[:, [1, 2]], Q[:, [2, 3]], Q[:, [3, 0]]], 1)
ue, cnt = np.unique(edges, axis=0, return_counts=True)
rim = np.zeros(len(P), bool); rim[ue[cnt == 1]] = True
eyeRim = rim & (np.minimum(np.linalg.norm(P - eye_c, axis=1), np.linalg.norm(P - eye_c * [-1, 1, 1], axis=1)) < eye_r * 1.7)
noseRim = rim & ~eyeRim & (np.abs(P[:, 0]) < 0.3) & (P[:, 2] > eye_c[2]) & (P[:, 1] > eye_c[1] - 0.62)
mouthRim = P[noseRim & (P[:, 1] < eye_c[1] - 0.35)]
mouth = mouthRim.mean(0) if len(mouthRim) else np.zeros(3)
print('mouth', mouth, np.ptp(mouthRim, axis=0) if len(mouthRim) else 0)
print('lash rim', eyeRim.sum(), 'nose/mouth rim', noseRim.sum(), P[noseRim][:, 1].round(2)[:40])
np.savez('/tmp/head_dbg.npz', P=P, Q=Q, uv=uv, src=src, T=T, rim=rim, lip=lip, eye_c=eye_c, eye_r=eye_r)

# ---- Write: positions normalised, 16-bit, base64 ----------------------------------------------------
lo, hi = X.min(0), X.max(0)
pack = lambda a, t: base64.b64encode(np.asarray(a).astype(t).tobytes()).decode()
smooth = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
json.dump({
    'source': 'MakeHuman base mesh and morph targets (CC0), reshaped by tools/buildHead.py',
    'min': lo.round(5).tolist(), 'max': hi.round(5).tolist(),
    'pos': pack(np.round((X - lo) / (hi - lo) * 65535), '<u2'),
    'uv': pack(np.round(uv * 65535), '<u2'),
    'quad': pack(SQ, '<u2'),
    'weld': pack(src, '<u2'),
    'lips': pack(np.round(smooth(0.25, 0.48, lip[src]) * 255), 'u1'),
    'rim': pack((eyeRim[src] * 1 + noseRim[src] * 2), 'u1'),
    'mouth': mouth.round(5).tolist(),
    'eye': {'centre': eye_c.round(5).tolist(), 'radius': round(eye_r, 5)},
}, open(OUT, 'w'))
print('wrote', OUT, OUT.stat().st_size)
