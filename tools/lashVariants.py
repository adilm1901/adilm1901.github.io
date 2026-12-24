# Which export recipe keeps strands' shape? Uses lashNearest.ts dumps: every Sim as designer x every Sim as wearer.
# Error = how far each rung lands from where it would be if the whole strand followed its root, in mm (blend shapes only; bones move a strand as one).
import sys, json, glob, numpy as np
d, lashf = sys.argv[1:3]
sims = [json.load(open(f)) for f in sorted(glob.glob(d + '/sim*.json'))]
P = np.array(json.load(open(lashf))).reshape(-1, 28, 3)[:, :14].reshape(-1, 7, 2, 3)  # strand, rung, edge, xyz
R = np.array(sims[0]['rest']).reshape(-1, 3); near_eye = np.abs(R[:, 1] - 1.75) < 0.05; R = R[near_eye]
B = [np.array(s['bg']).reshape(-1, 3)[near_eye] for s in sims]
def nn(X): s = X.shape; Y = X.reshape(-1, 3); return np.concatenate([((Y[i:i+400, None] - R[None])**2).sum(-1).argmin(1) for i in range(0, len(Y), 400)]).reshape(s[:-1])
# True lid movement at each root: interpolated along the head edge the root sits on (not the nearest point).
T = np.array(sims[0]['hi']).reshape(-1, 3); full = np.array(sims[0]['rest']).reshape(-1, 3); FB = [np.array(x['bg']).reshape(-1, 3) for x in sims]
E = np.unique(np.sort(np.vstack([T[:, [0, 1]], T[:, [1, 2]], T[:, [0, 2]]]), axis=1), axis=0); E = E[(np.abs(full[E[:, 0], 1] - 1.75) < 0.05)]
C = P[:, 0].mean(1); a0, ab = full[E[:, 0]], full[E[:, 1]] - full[E[:, 0]]
tt = np.clip(((C[:, None] - a0) * ab).sum(-1) / np.maximum((ab**2).sum(-1), 1e-14), 0, 1); dd = np.linalg.norm(a0 + tt[..., None] * ab - C[:, None], axis=-1); ei = dd.argmin(1); ti = tt[np.arange(len(C)), ei][:, None]
print('root to its head edge, mm: max %.2f' % (dd.min(1).max() * 1000))
LID = [b[E[ei, 0]] * (1 - ti) + b[E[ei, 1]] * ti for b in FB]
nr = nn(P[:, 0]); off = np.array([np.linalg.norm(b[nr] - l[:, None], axis=-1) * 1000 for b, l in zip(B, LID)])
print('at the root, nearest-point move vs true lid move, mm: mean %.2f p95 %.2f; roots off by >2 mm on some Sim: %d of %d' % (off.mean(), np.percentile(off, 95), (off.max(0).max(1) > 2).sum(), off.shape[1]))
for q in np.where(off.max(0).max(1) > 2)[0][:6]: print('  strand', q, 'root', (C[q]*1000).round(1), 'nearest', (R[nr[q]]*1000).round(1).tolist())
def run(name, k, comp, solve):
    k = np.array(k)[None, :, None, None]; same, other, bend, rt = [], [], [], []
    for a, A in enumerate(B):
        D = LID[a][:, None, None]; X = P.copy()
        if comp: X = P + (1 - k) * D
        if solve:
            for _ in range(6): X = P + D - k * A[nn(X)]
        idx = nn(X)
        for w, W in enumerate(B):
            Y = X + k * W[idx]; ideal = P + LID[w][:, None, None]; e = np.linalg.norm(Y - ideal, axis=-1) * 1000
            (same if a == w else other).append(e.max(axis=(1, 2)))
            if a != w: rt.append(e[:, 0].max(1))
            c = Y.mean(2); i0 = P.mean(2); seg = lambda q: np.diff(q, axis=1) / np.linalg.norm(np.diff(q, axis=1), axis=-1, keepdims=True)
            t = lambda q: np.degrees(np.arccos(np.clip((seg(q)[:, 1:] * seg(q)[:, :-1]).sum(-1), -1, 1))).max(1)
            if a != w: bend.append(t(c) - t(i0))
    q = lambda x: f"mean {np.mean(x):.2f} p95 {np.percentile(np.concatenate(x), 95):.2f} max {np.max(x):.2f}"
    print(f"{name:34s} own Sim: {q(same)} mm | other Sims: {q(other)} mm | roots {q(rt)} | extra kink on others p95 {np.percentile(np.concatenate(bend), 95):.0f} deg")
one = [1]*7
run('now: all 3f', one, False, False)
run('faded, as CC does', [1, .85, .7, .55, .4, .25, .1], False, False)
for n, k in {'slow fade': [1, .85, .7, .55, .4, .25, .1], 'even fade to 0': [1, .83, .67, .5, .33, .17, 0], 'quick fade': [1, .75, .5, .25, .1, 0, 0], 'root only': [1, 0, 0, 0, 0, 0, 0]}.items():
    run(n + ' + lid move', k, True, False); run(n + ' + lid move, solved', k, True, True)
run('all 3f, solved', one, True, True)
run('none + lid move', [0]*7, True, False)
D = np.array(LID) * 1000; print('lid blend move mm, mean over strands per Sim (x,y,z):', [[round(v, 1) for v in np.r_[np.abs(x[:, 0]).mean(), x[:, 1:].mean(0)]] for x in D])
# Combined recipe: solve each rung as a pair (no twist) on the designer Sim; a strand whose rungs can't land within `tol` mm moves as one piece (k = 0).
print()
def combo(name, k, tol):
    k0 = np.array(k, float); same, other, rt, tipe, bend, fb = [], [], [], [], [], 0
    for a, A in enumerate(B):
        D = LID[a][:, None]; best = np.full(P.shape[:2], 1e9); off = np.zeros(P.shape[:2] + (3,)); o = (1 - k0)[None, :, None] * D
        for _ in range(8):
            mv = k0[None, :, None, None] * A[nn(P + o[:, :, None])]; res = np.linalg.norm(o[:, :, None] + mv - D[:, :, None], axis=-1).max(-1) * 1000
            m = res < best; best[m] = res[m]; off[m] = o[m]; o = D - mv.mean(2)
        bad = best.max(1) > tol; fb += bad.sum(); K = np.where(bad[:, None], 0, k0[None]); off[bad] = np.broadcast_to(D, off.shape)[bad]
        X = P + off[:, :, None]; idx = nn(X)
        for w, W in enumerate(B):
            Y = X + K[..., None, None] * W[idx]; e = np.linalg.norm(Y - (P + LID[w][:, None, None]), axis=-1) * 1000
            (same if a == w else other).append(e.max((1, 2)))
            if a == w: continue
            rt.append(e[:, 0].max(1)); tipe.append(e[:, -1].max(1))
            seg = lambda q: np.diff(q, axis=1) / np.linalg.norm(np.diff(q, axis=1), axis=-1, keepdims=True)
            t = lambda q: np.degrees(np.arccos(np.clip((seg(q)[:, 1:] * seg(q)[:, :-1]).sum(-1), -1, 1))).max(1)
            bend.append(t(Y.mean(2)) - t(P.mean(2)))
    q = lambda x: f"mean {np.mean(x):.2f} p95 {np.percentile(np.concatenate(x), 95):.2f} max {np.max(x):.2f}"
    print(f"{name:26s} tol {tol}: own {q(same)} | others roots {q(rt)} | others tips {q(tipe)} | kink p95 {np.percentile(np.concatenate(bend), 95):.0f} | one-piece strands {fb / len(B):.0f}%")
fades = {'quick': [1, .75, .5, .25, .1, 0, 0], 'even to 0': [1, .83, .67, .5, .33, .17, 0], 'half quick': [.8, .6, .4, .2, .1, 0, 0], 'smooth': [1, .9, .65, .35, .1, 0, 0], 'flat .5': [.5, .42, .33, .25, .17, .08, 0]}
for n, k in fades.items():
    for tol in (0.4, 0.8, 1.2): combo(n, k, tol)
