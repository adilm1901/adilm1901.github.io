// Can one lash item hold several sheets, each with its own patch of texture? What installed CC does: connected sheets per mesh, the texture patch
// each uses, whether left and right share it, and the texture size (the glasses area is x 1/2-3/4, y 1/16-1/8 of it).
import { readdirSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { parseGeom } from '../src/ripper/formats';
import { readCasp } from '../src/pack/casp';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/'; let n = 0; const done = new Set<string>();
for (const f of readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.package') && /lash/i.test(f))) {
  n++; const p = await Package.open(await nodeSource(dir + f)); const ce = p.entries.find((e) => e.type === 0x034aeecb); if (!ce) continue; const c = readCasp(await p.read(ce));
  if (![11, 57].includes(c.bodyType)) continue; const te = p.entries.find((e) => e.type === 0x3453cf95); let tex = '?'; if (te) { const d = await p.read(te); const v = new DataView(d.buffer, d.byteOffset); tex = `${v.getUint16(8, true)}x${v.getUint16(10, true)} mips ${v.getUint16(12, true)}`; }
  for (const i of c.lods.find((l) => l.lod === 0)!.indexes) {
    const k = c.links[i].instance; const e = p.entries.find((e) => e.type === 0x015a1849 && e.instance === k); if (!e || done.has(k)) continue; done.add(k); const g = parseGeom(await p.read(e)); const N = g.positions.length / 3;
    if (N > 2500) continue; const par = Array.from({ length: N }, (_, i) => i); const find = (x: number): number => (par[x] === x ? x : (par[x] = find(par[x])));
    for (let t = 0; t < g.indices.length; t += 3) { par[find(g.indices[t])] = find(g.indices[t + 1]); par[find(g.indices[t + 1])] = find(g.indices[t + 2]); }
    const s = new Map<number, number[]>(); for (let v = 0; v < N; v++) (s.get(find(v)) ?? s.set(find(v), []).get(find(v))!).push(v);
    console.log(`#${n} slot ${c.bodyType} texture ${tex} verts ${N}: ${[...s.values()].slice(0, 10).map((vs) => { const r = (a: Float32Array, k: number, w: number, m: number) => { const x = vs.map((v) => a[v * w + k] * m); return `${Math.min(...x).toFixed(2)}-${Math.max(...x).toFixed(2)}`; }; return `[${vs.length}pts ${g.positions[vs[0] * 3] > 0 ? 'L' : 'R'} y${r(g.positions, 1, 3, 1000)} u${r(g.uvs, 0, 2, 1)} v${r(g.uvs, 1, 2, 1)}]`; }).join(' ')}${s.size > 10 ? ` +${s.size - 10}` : ''}`);
  }
}
