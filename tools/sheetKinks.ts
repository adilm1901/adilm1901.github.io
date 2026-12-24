// How bent do lash sheets get? For several fades and point counts: the sharpest extra bend along each column, and sideways between neighbours, on every Sim.
// Also: how far raised rows miss the lid, per height, if pinned to the lid spot itself. Arg: e2e folder.
import { readFileSync, readdirSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { parseGeom } from '../src/ripper/formats';
import { lidPoint } from '../src/lashes/lashGeometry';
import { RUNGS } from '../src/lashes/lashSheet';
import type { LashLine } from '../src/ripper/lashLine';
import { nodeSource } from './nodeSource';
const out = process.argv[2]; const L = readdirSync(out).filter((f) => /^line\d/.test(f)).map((f) => JSON.parse(readFileSync(`${out}/${f}`, 'utf8')) as LashLine);
const near = (W: LashLine, q: number[]) => { const R = W.skin!.rest, B = W.skin!.blend; let b = 1e9, at = 0; for (let k = 0; k < R.length; k += 3) { const d = (R[k] - q[0]) ** 2 + (R[k + 1] - q[1]) ** 2 + (R[k + 2] - q[2]) ** 2; if (d < b) (b = d), (at = k); } return [B[at], B[at + 1], B[at + 2]]; };
const sub = (a: number[], b: number[]) => a.map((v, k) => v - b[k]), H = (a: number[]) => Math.hypot(...a); const pct = (x: number[], p: number) => [...x].sort((a, b) => a - b)[Math.floor(x.length * p)].toFixed(2);
const ang = (a: number[], b: number[]) => (Math.acos(Math.min(1, Math.max(-1, a.reduce((t, v, k) => t + v * b[k], 0) / (H(a) * H(b) || 1)))) * 180) / Math.PI;
const cols: { q: number[][]; g: string }[] = []; for (const [i, A] of L.entries()) { const p = await Package.open(await nodeSource(`${out}/lash${i}.package`)); const g = parseGeom(await p.read(p.entries.find((e) => e.type === 0x015a1849)!)); for (let c = 0; c < g.positions.length / 3; c += RUNGS) cols.push({ q: Array.from({ length: RUNGS }, (_, r) => [0, 1, 2].map((k) => g.positions[(c + r) * 3 + k])), g: A.gender! }); }
const at = (q: number[][], u: number) => { const f = Math.min(RUNGS - 1.0001, u * (RUNGS - 1)), i = Math.floor(f); return q[i].map((v, k) => v + (q[i + 1][k] - v) * (f - i)); };
for (const n of [7, 6, 5]) for (const [full, tip] of [[.2, .29], [.2, .1], [.2, 0], [0, 0], [0, -.5], [0, -.8], [0, -1], [-1, 1.5], [-1, 2], [-1, 3]]) { // full -1 = the curve (1-u)^tip
  const kink: number[] = [], len: number[] = [], tilt: number[] = [];
  for (const W of L) for (const c of cols) { if (c.g !== W.gender) continue; const q = Array.from({ length: n }, (_, r) => at(c.q, r / (n - 1))); const m = q.map((x, r) => { const u = r / (n - 1); const f = full < 0 ? (1 - u) ** tip : Math.max(0, u <= full ? 1 : 1 - ((1 - tip) * (u - full)) / (1 - full)); const d = near(W, x); return x.map((v, k) => v + f * d[k]); });
    let worst = 0; for (let r = 1; r + 1 < n; r++) worst = Math.max(worst, ang(sub(m[r], m[r - 1]), sub(m[r + 1], m[r])) - ang(sub(q[r], q[r - 1]), sub(q[r + 1], q[r]))); kink.push(worst); len.push(H(sub(m[n - 1], m[0])) / H(sub(q[n - 1], q[0]))); const el = (v: number[]) => (Math.atan2(v[1], Math.hypot(v[0], v[2])) * 180) / Math.PI; tilt.push(el(sub(m[n - 1], m[0])) - el(sub(q[n - 1], q[0]))); }
  console.log(full < 0 ? `points ${n} curve ^${tip}: extra bend deg median ${pct(kink, .5)} p95 ${pct(kink, .95)}` : `points ${n} full to ${full} tip ${tip < 0 ? `0 at ${(1 / (1 - tip)).toFixed(2)}` : tip}: extra bend deg median ${pct(kink, .5)} p95 ${pct(kink, .95)} | length ${pct(len, .05)}/${pct(len, .5)}/${pct(len, .95)} | tilt ${pct(tilt, .5)}/${pct(tilt, .95)}`);
}
for (const h of [1, 2, 4]) { const M: number[][] = []; for (const W of L) for (const side of ['left', 'right'] as const) W.anchors![side].forEach((_, c) => { const p = lidPoint(W.anchors![side], c, h, true); (M[c] ??= []).push(H(sub(p.skin.blend!, near(W, p.at))) * 1000); }); console.log(`raised ${h} mm: mean miss inner->outer (mm)`, M.map((x) => (x.reduce((a, b) => a + b) / x.length).toFixed(1)).join(' ')); }
