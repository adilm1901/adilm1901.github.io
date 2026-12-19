// EA glasses (body type 11): texture formats, region maps, mesh shaders and material texture keys, to reuse by reference.
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
const texTypes = new Map<string, number>(), regions = new Map<string, number>(), shaders = new Map<string, number>(), geomTgis = new Map<string, number>();
const inc = (m: Map<string, number>, k: string) => m.set(k, (m.get(k) ?? 0) + 1);
let n = 0, sample = '';
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 11 || f.origin !== 'game') continue;
  n++;
  const tex = c.links[c.textureIndex]; if (tex) inc(texTypes, tex.type.toString(16));
  for (const l of c.links) if (l.type === 0xac16fbec) inc(regions, l.instance);
  const lod0 = c.lods.find((l) => l.lod === 0);
  if (!lod0 || n > 400) continue;
  const gk = c.links[lod0.indexes[0]];
  const gf = await g.read(T.GEOM, gk.instance); if (!gf) continue;
  const d = gf.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const ext = v.getInt32(12, true), int = v.getInt32(16, true);
  const chunkPos = v.getUint32(20 + (ext + int) * 16, true);
  const tgiOff = v.getInt32(chunkPos + 8, true), shader = v.getUint32(chunkPos + 16, true);
  inc(shaders, shader.toString(16));
  if (shader === 0x5eda9cde) {
    const base = chunkPos + 8 + tgiOff + 4; // tgiOff is relative to the field after it
    const cnt = v.getInt32(base - 4 + 0, true);
    for (const b of [chunkPos + tgiOff, chunkPos + 8 + tgiOff, chunkPos + 12 + tgiOff]) {
      const k = v.getInt32(b, true);
      if (k > 0 && k < 10) { for (let i = 0; i < k; i++) { const q = b + 4 + i * 16; inc(geomTgis, `${v.getUint32(q, true).toString(16)}:${v.getUint32(q + 4, true).toString(16)}:${v.getBigUint64(q + 8, true).toString(16)}`); } if (!sample) sample = c.name; break; }
    }
    void cnt;
  }
}
const top = (m: Map<string, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 8);
console.log('EA glasses parts', n, '\ntexture types', top(texTypes), '\nregion maps', top(regions), '\nshaders', top(shaders), '\nSimGlass material texture keys', top(geomTgis), '\nsample', sample);
