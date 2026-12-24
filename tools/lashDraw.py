# Contact sheet of lashNearest.ts dumps. Per Sim: side view with the "nearest" model, side view with the "uv1" model, front view "nearest".
# With a third argument (raw 512x256 RGBA from dumpSheets.ts) the sheets are drawn with their painted lashes instead of solid black.
import sys, json, glob, numpy as np
from PIL import Image
d = sys.argv[1]; S = 9000
TEX = np.fromfile(sys.argv[3], np.uint8).reshape(256, 512, 4) if len(sys.argv) > 3 else None
def view(P, I, L, LI, side, c, UV=None):
    W, H = 420, 300; img = np.full((H, W, 3), 210, np.uint8); zb = np.full((H, W), -1e9)
    def tri(V, T, col, uv=None):
        if side: X = c[2] - V[:, 2]; Z = V[:, 0]       # looking from the Sim's left, face points left
        else: X = V[:, 0] - c[0]; Z = V[:, 2]
        px = X * S + W / 2; py = (c[1] - V[:, 1]) * S + H / 2
        for t in T:
            x, y, z = px[t], py[t], Z[t]
            x0, x1, y0, y1 = int(max(0, x.min())), int(min(W - 1, x.max() + 1)), int(max(0, y.min())), int(min(H - 1, y.max() + 1))
            if x0 > x1 or y0 > y1: continue
            a = (x[1]-x[0])*(y[2]-y[0])-(x[2]-x[0])*(y[1]-y[0])
            if abs(a) < 1e-9: continue
            gx, gy = np.meshgrid(np.arange(x0, x1+1), np.arange(y0, y1+1))
            u = ((gx-x[0])*(y[2]-y[0])-(x[2]-x[0])*(gy-y[0]))/a; v = ((x[1]-x[0])*(gy-y[0])-(gx-x[0])*(y[1]-y[0]))/a
            zz = z[0]+u*(z[1]-z[0])+v*(z[2]-z[0]); m = (u >= 0)&(v >= 0)&(u+v <= 1)&(zz > zb[y0:y1+1, x0:x1+1])
            if uv is not None:
                q = uv[t[0]][:, None, None]*(1-u-v) + uv[t[1]][:, None, None]*u + uv[t[2]][:, None, None]*v; tx = np.clip((q[0]-.5)*4*512, 0, 511).astype(int); ty = np.clip((q[1]-1/16)*16*256, 0, 255).astype(int); al = TEX[ty, tx, 3:4]/255.0; im = img[y0:y1+1, x0:x1+1]; im[m] = (im*(1-al) + 10*al).astype(np.uint8)[m]; continue
            zb[y0:y1+1, x0:x1+1][m] = zz[m]
            if col is None:
                n = np.cross(V[t[1]]-V[t[0]], V[t[2]]-V[t[0]]); n = n/(np.linalg.norm(n)+1e-12); k = 0.45+0.5*abs(n[0] if side else n[2]); cc = (np.array([225, 170, 140])*k).astype(np.uint8)
            else: cc = col
            img[y0:y1+1, x0:x1+1][m] = cc
    tri(P, I, None); tri(L, LI, np.array([10, 10, 10], np.uint8), UV if TEX is not None else None); return img
rows = []
for f in sorted(glob.glob(d + '/' + (sys.argv[2] if len(sys.argv) > 2 else 'm0') + '_sim*.json')):
    j = json.load(open(f)); A = lambda k: np.array(j[k]).reshape(-1, 3)
    P, I, LI = A('head'), A('hi').astype(int), A('li').astype(int); U, N = A('none'), A('near')
    if TEX is not None: LI = LI[:, :]; UV = np.array(j['uv0']).reshape(-1, 2); LI = LI[LI[:, 0] // (len(N)//8) % 2 == 0] if len(N) % 8 == 0 else LI
    else: UV = None
    m = U[:, 0] > 0; c = U[m].mean(0); keep = lambda V, T: T[(V[T][:, :, 0] > 0).all(1)]
    near = np.abs(P[I].mean(1) - c).max(1) < 0.05; Ih = I[near]
    rows.append(np.hstack([view(P, Ih, N, keep(N, LI), True, c, UV), view(P, Ih, U, keep(U, LI), True, c, UV), view(P, Ih, N, keep(N, LI), False, c, UV)]))
Image.fromarray(np.vstack(rows)).save(d + '/' + (sys.argv[2] if len(sys.argv) > 2 else 'm0') + '.png'); print(len(rows), 'sims')
