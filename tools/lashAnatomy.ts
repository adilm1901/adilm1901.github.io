// How working CC lashes are built: split the mesh into connected cards, order each card's points root→tip, and show what changes along it. "dump <out>" also writes geometry JSON per package.
import { readdirSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { parseGeom } from '../src/ripper/formats';
import { readCasp } from '../src/pack/casp';
import type { LashLine } from '../src/ripper/lashLine';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/'; const out = process.argv[2];
const L = JSON.parse(readFileSync(process.argv[3], 'utf8')) as LashLine; const line = [...L.left, ...L.right].map((p) => p.rest);
const files = readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.package') && (/lash/i.test(f) || statSync(dir + f).mtimeMs > Date.parse('2026-12-20')));
let n = 0; const done = new Set<string>();
for (const f of files) {
  n++; const p = await Package.open(await nodeSource(dir + f)); const c = p.entries.find((e) => e.type === 0x034aeecb); if (!c) continue;
  const casp = readCasp(await p.read(c)); if (![11, 57].includes(casp.bodyType) || !(casp.ageGender & 0x20)) continue;
  const lod0 = casp.lods.find((l) => l.lod === 0)!.indexes.map((i) => casp.links[i].instance); const ours = statSync(dir + f).mtimeMs > Date.parse('2026-12-20');
  for (const inst of lod0) {
    const e = p.entries.find((e) => e.type === 0x015a1849 && e.instance === inst); if (!e || done.has(inst)) continue; done.add(inst);
    const g = parseGeom(await p.read(e)); const N = g.positions.length / 3;
    const P = (v: number) => [0, 1, 2].map((k) => g.positions[v * 3 + k]);
    const par = Array.from({ length: N }, (_, i) => i); const find = (x: number): number => (par[x] === x ? x : (par[x] = find(par[x])));
    const byPos = new Map<string, number>(); for (let v = 0; v < N; v++) { const k = P(v).map((x) => x.toFixed(5)).join(); if (byPos.has(k)) par[find(v)] = find(byPos.get(k)!); else byPos.set(k, v); }
    for (let t = 0; t < g.indices.length; t += 3) { par[find(g.indices[t])] = find(g.indices[t + 1]); par[find(g.indices[t + 1])] = find(g.indices[t + 2]); }
    const parts = new Map<number, number[]>(); for (const v of byPos.values()) (parts.get(find(v)) ?? parts.set(find(v), []).get(find(v))!).push(v);
    const d = (v: number) => Math.min(...line.map((q) => Math.hypot(...P(v).map((x, k) => x - q[k])))) * 1000;
    console.log(`\n#${n} ${ours ? 'OURS ' + statSync(dir + f).mtime.toISOString().slice(5, 16) : 'cc'} slot ${casp.bodyType} verts ${N} tris ${g.indices.length / 3} cards ${parts.size} (sizes ${[...parts.values()].map((x) => x.length).slice(0, 12)}) shader ${g.shader.toString(16)}`);
    if (out) writeFileSync(`${out}/cc${n}_${inst.slice(-4)}.json`, JSON.stringify({ ours, pos: [...g.positions], idx: [...g.indices], tags: [...g.tags!], uv1: [...g.uv1!], part: Array.from({ length: N }, (_, v) => find(v)) }));
    const show = [...parts.values()].filter((vs) => vs.some((v) => P(v)[0] > 0)).sort((a, b) => b.length - a.length)[ours ? 6 : 0];
    if (ours) continue;
    for (const v of show.sort((a, b) => d(a) - d(b)).slice(0, 40)) console.log(`   ${d(v).toFixed(1).padStart(5)}mm from line  pos ${P(v).map((x) => (x * 1000).toFixed(1)).join(',')}  tag ${(g.tags![v] >>> 0).toString(16).padStart(8, '0')}  uv1 ${g.uv1![v * 2].toFixed(4)},${g.uv1![v * 2 + 1].toFixed(4)}  bones ${[0, 1, 2, 3].filter((k) => g.boneWeight![v * 4 + k] > 0).map((k) => g.boneHashes[g.boneIdx![v * 4 + k]].toString(16).slice(0, 4) + ':' + g.boneWeight![v * 4 + k].toFixed(2)).join(' ')}`);
  }
}
