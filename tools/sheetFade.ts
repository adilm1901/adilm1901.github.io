// Which "follow the face" fade keeps lash sheets truest? Applies the nearest-point rule on every Sim for several fades, per row. Also runs CC sheets
// (edges traced from lash-line points outwards aren't known, so CC is measured root-to-tip by shared uv1). Args: e2e folder, CC packages.
import { readFileSync, readdirSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { parseGeom } from '../src/ripper/formats';
import { RUNGS } from '../src/lashes/lashSheet';
import type { LashLine } from '../src/ripper/lashLine';
import { nodeSource } from './nodeSource';
const [out, ...cc] = process.argv.slice(2); const L = readdirSync(out).filter((f) => /^line\d/.test(f)).map((f) => JSON.parse(readFileSync(`${out}/${f}`, 'utf8')) as LashLine);
const nearOf = (W: LashLine) => { const R = W.skin!.rest, B = W.skin!.blend; return (q: number[]) => { let b = 1e9, at = 0; for (let k = 0; k < R.length; k += 3) { const d = (R[k] - q[0]) ** 2 + (R[k + 1] - q[1]) ** 2 + (R[k + 2] - q[2]) ** 2; if (d < b) (b = d), (at = k); } return [B[at], B[at + 1], B[at + 2]]; }; };
const sub = (a: number[], b: number[]) => a.map((v, k) => v - b[k]); const H = (a: number[]) => Math.hypot(...a); const pct = (x: number[], p: number) => [...x].sort((a, b) => a - b)[Math.floor(x.length * p)]?.toFixed(2);
type Col = { q: number[][]; f: number[]; row: string; g: string };
const run = (cols: Col[], fade: ((u: number) => number) | null, label: string) => {
  const by = new Map<string, { len: number[]; tilt: number[]; tip: number[]; lid: number[] }>();
  for (const W of L) { const near = nearOf(W); for (const c of cols) { if (c.g !== W.gender) continue; const s = by.get(c.row) ?? by.set(c.row, { len: [], tilt: [], tip: [], lid: [] }).get(c.row)!; const n = c.q.length;
    const d = c.q.map((x, r) => near(x).map((v) => v * (fade ? fade(r / (n - 1)) : c.f[r]))); const a = sub(c.q[n - 1], c.q[0]), b = a.map((v, k) => v + d[n - 1][k] - d[0][k]); const el = (v: number[]) => (Math.atan2(v[1], Math.hypot(v[0], v[2])) * 180) / Math.PI;
    s.len.push(H(b) / H(a)); s.tilt.push(el(b) - el(a)); s.tip.push(H(sub(d[n - 1], d[0])) * 1000); s.lid.push(H(d[0]) * 1000); } }
  for (const [r, s] of by) console.log(`${label.padEnd(16)} ${r}: length x ${pct(s.len, .05)} / ${pct(s.len, .5)} / ${pct(s.len, .95)} | tilt ${pct(s.tilt, .05)} / ${pct(s.tilt, .5)} / ${pct(s.tilt, .95)} | tip vs root mm ${pct(s.tip, .5)} / ${pct(s.tip, .95)} | lid moved ${pct(s.lid, .5)}`);
};
const ours: Col[] = []; const lowY = (A: LashLine) => new Set([...A.lower!.anchors!.left, ...A.lower!.anchors!.right].map((s) => s.rest.map((x) => x.toFixed(5)).join()));
for (const [i, A] of L.entries()) { const p = await Package.open(await nodeSource(`${out}/lash${i}.package`)); const g = parseGeom(await p.read(p.entries.find((e) => e.type === 0x015a1849)!)); const n = g.positions.length / 3; const lineY = new Set([...A.anchors!.left, ...A.anchors!.right].map((s) => s.rest.map((x) => x.toFixed(5)).join()));
  for (let c = 0; c < n; c += RUNGS) { const q = Array.from({ length: RUNGS }, (_, r) => [0, 1, 2].map((k) => g.positions[(c + r) * 3 + k])); ours.push({ q, f: q.map((_, r) => ((g.tags![c + r] >> 16) & 255) / 63), row: lowY(A).has(q[0].map((x) => x.toFixed(5)).join()) ? 'lower row ' : lineY.has(q[0].map((x) => x.toFixed(5)).join()) ? 'line row  ' : 'raised row', g: A.gender! }); } }
console.log('columns 5% / median / 95%; our mean length mm', (ours.reduce((t, c) => t + H(sub(c.q[RUNGS - 1], c.q[0])), 0) / ours.length * 1000).toFixed(1));
run(ours, null, 'as built'); for (const [full, tip] of [[.2, .29], [.2, .5], [.2, .75], [.2, 1], [.2, 0]]) run(ours, (u) => (u <= full ? 1 : 1 - ((1 - tip) * (u - full)) / (1 - full)), `tip ${tip}`);
for (const f of cc) { const p = await Package.open(await nodeSource(f)); let g = null as ReturnType<typeof parseGeom> | null; for (const e of p.entries.filter((e) => e.type === 0x015a1849)) { const x = parseGeom(await p.read(e)); if (!g || x.positions.length > g.positions.length) g = x; } if (!g) continue;
  const m = new Map<string, number[]>(); for (let v = 0; v < g.positions.length / 3; v++) { const k = `${g.uv1![v * 2].toFixed(5)},${g.uv1![v * 2 + 1].toFixed(5)}`; (m.get(k) ?? m.set(k, []).get(k)!).push(v); }
  const cols: Col[] = []; for (const vs of m.values()) { const f = (v: number) => (((g!.tags![v] >> 16) & 255) & 63) / 63; const s = [...vs].sort((a, b) => f(b) - f(a)); if (f(s[0]) < .95 || f(s.at(-1)!) > .6) continue; const P = (v: number) => [0, 1, 2].map((k) => g!.positions[v * 3 + k]); const root = P(s[0]); const far = s.reduce((a, b) => (H(sub(P(b), root)) > H(sub(P(a), root)) ? b : a)); cols.push({ q: [root, P(far)], f: [f(s[0]), f(far)], row: `len ${(H(sub(P(far), root)) * 1000).toFixed(0)}`, g: 'female' }); }
  const len = cols.map((c) => H(sub(c.q[1], c.q[0])) * 1000); for (const c of cols) c.row = 'CC'; console.log(`CC columns ${cols.length}, median length ${pct(len, .5)} mm, tip follow ${pct(cols.map((c) => c.f[1]), .5)}`); run(cols, null, 'CC'); }
