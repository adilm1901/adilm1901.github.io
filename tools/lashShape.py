# Per lash mesh and movement model: how much strands change length and direction on each Sim compared with how they were modelled. Strand = points sharing one uv1.
import sys, json, glob, numpy as np
from collections import defaultdict
d = sys.argv[1]
for m in sorted({f.replace('\\', '/').split('/')[-1].split('_')[0] for f in glob.glob(d + '/m*_sim*.json')}):
    out = defaultdict(list)
    for f in sorted(glob.glob(d + f'/{m}_sim*.json')):
        j = json.load(open(f)); R = np.array(j['lrest']).reshape(-1, 3); b = np.array(j['b2']); u = np.array(j['uv1']).reshape(-1, 2).round(4); g = defaultdict(list)
        for v in range(len(R)):
            if R[v, 1] > 1.742: g[tuple(u[v])].append(v)
        for mod in ('near', 'uv', 'none'):
            Y = np.array(j[mod]).reshape(-1, 3)
            for vs in g.values():
                vs = np.array(vs); top = vs[b[vs] >= b[vs].max() - 1]; r = top[R[top, 2].argmin()]; t = vs[np.linalg.norm(R[vs] - R[r], axis=1).argmax()]
                a, c = R[t] - R[r], Y[t] - Y[r]; la, lc = np.linalg.norm(a), np.linalg.norm(c)
                if la < .003: continue
                pit = lambda q: np.degrees(np.arctan2(q[1], np.hypot(q[0], q[2])))
                out[mod].append((lc / la, pit(c) - pit(a), np.degrees(np.arccos(np.clip(a @ c / la / lc, -1, 1)))))
    for mod, x in out.items():
        x = np.array(x); print(f"{m} {mod:5s} length x{x[:, 0].mean():.2f} (5-95%: {np.percentile(x[:, 0], 5):.2f}-{np.percentile(x[:, 0], 95):.2f}) | tilts up by {x[:, 1].mean():.0f} deg ({np.percentile(x[:, 1], 5):.0f} to {np.percentile(x[:, 1], 95):.0f})")
