// Per body slot, how EA's own meshes follow the face: vertex ids (direct blend shapes), tag byte 2 (nearest-head-point), stitches. Up to 6 meshes a slot.
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { caspMeshes, parseCasp, parseGeom } from '../src/ripper/formats';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
type R = { parts: number; meshes: number; ids: number; idRange: string; b2: Set<string>; shaders: Set<string>; ex: string; noMesh: number };
const by = new Map<number, R>(); const seen = new Set<string>();
const casps = g.all(T.CASP); const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number);
const mine = casps.filter((_, i) => i % parts === part);
for (let i = 0; i < mine.length; i += 256) await Promise.all(mine.slice(i, i + 256).map(async (f) => {
  let c; try { c = parseCasp(await f.pkg.read(f.entry)); } catch { return; }
  const r = by.get(c.bodyType) ?? by.set(c.bodyType, { parts: 0, meshes: 0, ids: 0, idRange: '', b2: new Set(), shaders: new Set(), ex: c.name, noMesh: 0 }).get(c.bodyType)!;
  r.parts++; const ks = caspMeshes(c); if (!ks.length) { r.noMesh++; return; }
  if (r.meshes >= 6) return;
  for (const k of ks) { if (seen.has(k.instance) || r.meshes >= 6) continue; seen.add(k.instance); r.meshes++; const m = await g.read(T.GEOM, k.instance, k.group); if (!m) { r.meshes--; continue; } try { const x = parseGeom(m.data); r.shaders.add(x.shader.toString(16)); if (x.vertexIds) { r.ids++; r.ex = c.name; const s = [...x.vertexIds].sort((a, b) => a - b); r.idRange = `${s[0]}–${s.at(-1)}`; } x.tags?.forEach((t) => r.b2.add(((t >> 16) & 255).toString(16))); } catch { r.meshes--; } }
}));
for (const [t, r] of [...by].sort((a, b) => a[0] - b[0])) if (r.meshes) console.log(`slot ${t} parts ${r.parts} meshes ${r.meshes} withIds ${r.ids} ${r.idRange} b2 ${[...r.b2].slice(0, 12)} shader ${[...r.shaders]} e.g. ${r.ex}`);
console.log('slots without meshes:', [...by].filter(([, r]) => !r.meshes).map(([t, r]) => `${t}(${r.parts} ${r.ex})`).join(' ').slice(0, 1500));
