// What each SimGlass texture slot points at in EA glasses: param -> TGI-list index -> key.
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
const NAMES: Record<number, string> = { 0xc3faac4f: 'AlphaMap', 0x6cc0fd85: 'DiffuseMap', 0xad528a60: 'SpecularMap', 0x6e56548a: 'NormalMap' };
const uses = new Map<string, number>();
let shown = 0;
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 11 || f.origin !== 'game') continue;
  const lod0 = c.lods.find((l) => l.lod === 0); if (!lod0) continue;
  const gf = await g.read(T.GEOM, c.links[lod0.indexes[0]].instance); if (!gf) continue;
  const d = gf.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const chunkPos = v.getUint32(20 + (v.getInt32(12, true) + v.getInt32(16, true)) * 16, true);
  if (v.getUint32(chunkPos + 16, true) !== 0x5eda9cde) continue;
  const list = chunkPos + 12 + v.getInt32(chunkPos + 8, true);
  const keys: string[] = [];
  for (let i = 0; i < v.getInt32(list, true); i++) keys.push(`${v.getUint32(list + 4 + i * 16, true).toString(16)}:${v.getUint32(list + 8 + i * 16, true).toString(16)}:${v.getBigUint64(list + 12 + i * 16, true).toString(16)}`);
  const m0 = chunkPos + 24, cnt = v.getInt32(m0 + 12, true);
  const slots: string[] = [];
  for (let k = 0; k < cnt; k++) {
    const e = m0 + 16 + k * 16, name = v.getUint32(e, true), type = v.getUint32(e + 4, true);
    if (type === 4 || type === 0x10004) {
      const idx = v.getUint32(m0 + v.getUint32(e + 12, true), true);
      const s = `${NAMES[name] ?? name.toString(16)}=${keys[idx] ?? 'idx' + idx}`;
      slots.push(s); uses.set(s, (uses.get(s) ?? 0) + 1);
    }
  }
  if (shown++ < 1) {
    console.log(c.name, 'params', cnt, 'mtnfSize', v.getInt32(chunkPos + 20, true), 'dataSize', v.getInt32(m0 + 8, true), 'keys', keys);
    for (let k = 0; k < cnt; k++) {
      const e = m0 + 16 + k * 16, name = v.getUint32(e, true), type = v.getUint32(e + 4, true), size = v.getUint32(e + 8, true), off = v.getUint32(e + 12, true);
      const vals = Array.from({ length: size }, (_, j) => (type === 1 ? v.getFloat32(m0 + off + j * 4, true).toFixed(4) : v.getUint32(m0 + off + j * 4, true).toString(16)));
      console.log('  ', name.toString(16), NAMES[name] ?? '', 'type', type, 'size', size, 'off', off, vals.join(' '));
    }
    const fo = chunkPos + 24 + v.getInt32(chunkPos + 20, true);
    console.log('  merge', v.getInt32(fo, true), 'sort', v.getInt32(fo + 4, true), 'verts', v.getInt32(fo + 8, true));
    const fc = v.getInt32(fo + 12, true); const fm = []; for (let k = 0; k < fc; k++) fm.push([v.getInt32(fo + 16 + k * 9, true), v.getInt32(fo + 20 + k * 9, true), d[fo + 24 + k * 9]]);
    console.log('  formats', JSON.stringify(fm), 'rcol key group', v.getUint32(20 + 12, true).toString(16));
  }
}
console.log([...uses].sort((a, b) => b[1] - a[1]).slice(0, 16));
