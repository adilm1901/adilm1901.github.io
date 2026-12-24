// The newest lash export in Mods: does anything differ between root and tip? And how CC lashes grade their data (tag bytes, uv1, bones) from root to tip along a strand.
import { readdirSync, statSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { parseGeom, type Geom } from '../src/ripper/formats';
import { readCasp } from '../src/pack/casp';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
const files = readdirSync(dir).filter((f) => f.endsWith('.package') && (/lash/i.test(f) || statSync(dir + f).mtimeMs > Date.parse('2026-12-20'))).sort((a, b) => statSync(dir + a).mtimeMs - statSync(dir + b).mtimeMs);
const load = async (f: string) => { const p = await Package.open(await nodeSource(dir + f)); const c = p.entries.find((e) => e.type === 0x034aeecb), e = p.entries.find((e) => e.type === 0x015a1849); return c && e ? { c: readCasp(await p.read(c)), g: parseGeom(await p.read(e)) } : null; };
const show = (g: Geom, v: number) => { const P = [0, 1, 2].map((k) => (g.positions[v * 3 + k] * 1000).toFixed(1)); const w = [0, 1, 2, 3].map((k) => g.boneWeight![v * 4 + k]).filter((x) => x > 0).map((x) => x.toFixed(2)); return `pos ${P} tag ${(g.tags![v] >>> 0).toString(16).padStart(8, '0')} uv1 ${g.uv1![v * 2].toFixed(4)},${g.uv1![v * 2 + 1].toFixed(4)} w ${w}`; };
let i = 0;
for (const f of files) {
  const r = await load(f); i++; if (!r || ![11, 57].includes(r.c.bodyType) || !(r.c.ageGender & 0x20)) continue;
  const { g } = r; const N = g.positions.length / 3; const ours = statSync(dir + f).mtimeMs > Date.parse('2026-12-20');
  console.log(`\n#${i} ${ours ? 'OURS' : 'cc'} changed ${statSync(dir + f).mtime.toISOString().slice(0, 16)} slot ${r.c.bodyType} verts ${N} tags ${[...new Set([...g.tags!].map((t) => (t >>> 0).toString(16)))].slice(0, 6)}`);
  if (ours) {
    const last = f === files.at(-1); if (!last) continue;
    // strands are 28 vertices (7 rungs x 2, front + back)
    let mixed = 0; const lens: number[] = [];
    for (let s = 0; s < N / 28; s++) { const a = s * 28; let bad = false; for (let k = 1; k < 28; k++) if (g.uv1![(a + k) * 2] !== g.uv1![a * 2] || g.uv1![(a + k) * 2 + 1] !== g.uv1![a * 2 + 1] || g.tags![a + k] !== g.tags![a]) bad = true; if (bad) mixed++; lens.push(Math.hypot(...[0, 1, 2].map((k) => g.positions[(a + 12) * 3 + k] - g.positions[a * 3 + k])) * 1000); }
    console.log(`  strands ${N / 28}, strands with mixed uv1/tag ${mixed}, length mm ${Math.min(...lens).toFixed(1)}–${Math.max(...lens).toFixed(1)}`);
    for (const s of [0, Math.floor(N / 56)]) for (let k = 0; k < 14; k += 2) console.log(`  strand ${s} rung ${k / 2} ${show(g, s * 28 + k)}`);
    let zmax = 0; for (let v = 0; v < N; v++) if (g.positions[v * 3 + 2] > g.positions[zmax * 3 + 2]) zmax = v; console.log('  front-most', show(g, zmax));
  } else {
    // correlation: forward distance vs b2 and uv1 v
    const rows = Array.from({ length: N }, (_, v) => v).filter((v) => g.positions[v * 3] > 0).sort((a, b) => g.positions[a * 3 + 2] - g.positions[b * 3 + 2]);
    const uv = new Set(rows.map((v) => `${g.uv1![v * 2].toFixed(3)},${g.uv1![v * 2 + 1].toFixed(3)}`)); console.log(`  distinct uv1 spots ${uv.size}/${rows.length}`);
    for (const q of [0, 0.25, 0.5, 0.75, 0.999]) console.log('  ', show(g, rows[Math.floor(q * rows.length)]));
    // across every mesh edge: how much b2 changes, and uv1
    const pairs: string[] = []; for (let t = 0; t < g.indices.length && pairs.length < 0; t += 3) pairs.push('');
  }
}
