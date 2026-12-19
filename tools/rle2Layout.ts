// How EA lays out an RLE2 texture's mips: header offsets per mip, and the ops used.
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
let shown = 0;
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 11 || f.origin !== 'game') continue;
  const tex = c.links[c.textureIndex]; if (!tex || tex.type !== T.RLE2) continue;
  const t = await g.read(T.RLE2, tex.instance); if (!t) continue;
  const d = t.data, v = new DataView(d.buffer, d.byteOffset, d.byteLength);
  const w = v.getUint16(8, true), h = v.getUint16(10, true), mips = v.getUint16(12, true), unk = v.getUint16(14, true);
  const hdr = []; for (let m = 0; m < mips; m++) hdr.push(Array.from({ length: 5 }, (_, k) => v.getInt32(16 + m * 20 + k * 4, true)));
  const ops = [0, 0, 0];
  for (let p = hdr[0][0]; p < hdr[1]?.[0] ?? hdr[0][1]; p += 2) ops[v.getUint16(p, true) & 3] += v.getUint16(p, true) >> 2;
  console.log(c.name, w + 'x' + h, 'mips', mips, 'unk', unk, 'size', d.length, 'ops t/a/o', ops.join('/'));
  console.log('   headers [cmd,c0,c1,a0,a1]:', hdr.map((x) => x.join(',')).join(' | '));
  if (++shown >= 2) break;
}
