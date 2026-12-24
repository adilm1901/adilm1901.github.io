# Root anchoring and smoothness of lash meshes (lashNearest.ts dumps). Upper lashes only.
import sys, json, glob, numpy as np
from collections import defaultdict
d = sys.argv[1]
for m in ('m0', 'm1', 'm2'):
    pin, rootmiss, rough = [], [], []
    for f in sorted(glob.glob(d + f'/{m}_sim*.json')):
        j = json.load(open(f)); A = lambda k: np.array(j[k]).reshape(-1, 3); R, N, U, H = A('lrest'), A('near'), A('none'), A('rest'); b = np.array(j['b2']); T = np.array(j['li']).reshape(-1, 3)
        # roots: full-strength points on the upper lid line (at or above 1743 mm, rearmost of each uv1 group)
        u = np.array(j['uv1']).reshape(-1, 2).round(4); g = defaultdict(list)
        for v in range(len(R)):
            if R[v, 1] > 1.7425 and b[v] >= 0x3a: g[tuple(u[v])].append(v)
        r = np.array([min(vs, key=lambda v: R[v, 2]) for vs in g.values()])
        pin += list(np.sqrt(((R[r][:, None] - H[None]) ** 2).sum(-1)).min(1) * 1000)
        rootmiss += list(np.linalg.norm(N[r] - U[r], axis=1) * 1000)
        # smoothness: how differently the two ends of each triangle edge get moved, per mm of that edge
        D = (N - R) * 1000; up = T[(R[T][:, :, 1] > 1.7425).all(1)]
        E = np.vstack([up[:, [0, 1]], up[:, [1, 2]], up[:, [0, 2]]]); L = np.linalg.norm(R[E[:, 0]] - R[E[:, 1]], axis=1) * 1000; k = L > .05
        rough += list(np.linalg.norm(D[E[k, 0]] - D[E[k, 1]], axis=1) / L[k])
    q = lambda x: f"mean {np.mean(x):.2f}, 95% {np.percentile(x, 95):.2f}, max {np.max(x):.2f}"
    print(m, len(r), 'roots | root to nearest head point mm:', q(pin), '| root off the lid after shaping mm:', q(rootmiss), '| stretch between joined points:', q(rough))
