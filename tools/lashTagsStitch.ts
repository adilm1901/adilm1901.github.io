// Vertex tags and stitch UVs on glasses-slot meshes (EA + CC lashes) by how far the vertex is from the skin, and on EA heads near the lid.
import { readdirSync } from 'node:fs';
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { Package } from '../src/ripper/dbpf';
import { caspMeshes, parseCasp, parseGeom, type Geom } from '../src/ripper/formats';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
const byte = (t: number) => [t & 255, (t >> 8) & 255, (t >> 16) & 255, (t >>> 24) & 255].map((x) => x.toString(16).padStart(2, '0')).join(' ');
const hist = (x: Geom) => { const m = new Map<number, number>(); x.tags?.forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)); return [...m].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t, n]) => `[${byte(t)}]×${n}`).join(' '); };
const st = (x: Geom) => { let same = 0, d = 0; x.stitchUv1.forEach(([u, v], i) => { const e = Math.hypot(u - x.uv1![i * 2], v - x.uv1![i * 2 + 1]); const m = Math.hypot(u + x.uv1![i * 2], v - x.uv1![i * 2 + 1]); if (Math.min(e, m) < 1e-4) same++; else d++; }); return `stitched ${x.stitchUv1.size}/${x.positions.length / 3} (same as uv1 ${same}, different ${d})`; };
console.log('tag bytes are b0 b1 b2 b3 (low first)');
const totals = new Map<string, Map<string, number>>();
const seen = new Set<string>(); const jobs = [];
for (const f of g.all(T.CASP)) jobs.push(f);
let shown = 0; const heads = new Set<string>();
for (let i = 0; i < jobs.length; i += 256) await Promise.all(jobs.slice(i, i + 256).map(async (f) => {
  let c; try { c = parseCasp(await f.pkg.read(f.entry)); } catch { return; }
  const kind = /^y[fm]Acc_Glasses/.test(c.name) ? 'glasses' : /^y[fm](Head|Acc_Hat|Acc_Earrings|Hat_|Hair_)/.exec(c.name)?.[1];
  if (!kind) return;
  for (const k of caspMeshes(c)) {
    if (seen.has(k.instance)) continue; seen.add(k.instance);
    if (kind !== 'glasses' && kind !== 'Head' && (totals.get(kind)?.size ?? 0) > 30) continue;
    const r = await g.read(T.GEOM, k.instance, k.group); if (!r) continue; let x; try { x = parseGeom(r.data); } catch { continue; }
    const m = totals.get(kind) ?? totals.set(kind, new Map()).get(kind)!;
    x.tags?.forEach((t) => m.set(byte(t), (m.get(byte(t)) ?? 0) + 1));
    if (kind === 'glasses' && shown < 6) { shown++; console.log('EA', c.name, 'ids', !!x.vertexIds, st(x), hist(x)); }
    if (kind === 'Head' && x.shader === 0x548394b9 && heads.size < 3 && !heads.has(k.instance)) { heads.add(k.instance); console.log('HEAD', c.name, 'ids', !!x.vertexIds, st(x), hist(x)); }
  }
}));
for (const [k, m] of totals) console.log('ALL', k, 'vertices by tag:', [...m].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([t, n]) => `[${t}]×${n}`).join(' '));
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/'; let n = 0;
for (const f of readdirSync(dir).filter((f) => /lash/i.test(f) && f.endsWith('.package') && !/filler/i.test(f))) {
  const p = await Package.open(await nodeSource(dir + f)); const e = p.entries.find((e) => e.type === T.GEOM); n++; if (!e) continue; const x = parseGeom(await p.read(e));
  if (x.shader === 0x5eda9cde) console.log(`cc${n}`, st(x), hist(x));
}
