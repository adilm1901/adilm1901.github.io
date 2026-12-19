// RLE2 writer test: EA glasses textures and a synthetic soft-alpha image, encode -> decode, max pixel error.
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { decodeRLE2, type Img } from '../src/ripper/textures';
import { encodeRLE2 } from '../src/pack/rle2';
import { diskFolder } from './pipeline-folder';
function compare(label: string, a: Img, data: Uint8Array) {
  const b = decodeRLE2(data);
  let maxA = 0, maxC = 0, n = 0;
  for (let i = 0; i < a.rgba.length; i += 4) {
    maxA = Math.max(maxA, Math.abs(a.rgba[i + 3] - b.rgba[i + 3]));
    if (a.rgba[i + 3] > 64) for (let k = 0; k < 3; k++) maxC = Math.max(maxC, Math.abs(a.rgba[i + k] - b.rgba[i + k]));
    if (a.rgba[i + 3]) n++;
  }
  const v = new DataView(data.buffer, data.byteOffset);
  console.log(label, `${b.width}x${b.height}`, 'mips', v.getUint16(12, true), 'bytes', data.length, 'visible px', n, 'max alpha err', maxA, 'max colour err', maxC);
}
// Synthetic: soft vertical stripes in the glasses region.
const syn: Img = { width: 1024, height: 2048, rgba: new Uint8ClampedArray(1024 * 2048 * 4) };
for (let y = 128; y < 256; y++) for (let x = 512; x < 768; x++) {
  const f = (x % 16) / 15, a = Math.max(0, 1 - Math.abs(f * 2 - 1) * 1.3);
  const o = (y * 1024 + x) * 4; syn.rgba[o] = 30 + (x >> 4) * 10; syn.rgba[o + 1] = 20; syn.rgba[o + 2] = 200 - (x >> 4) * 8; syn.rgba[o + 3] = Math.round(a * 255);
}
compare('synthetic', syn, encodeRLE2(syn));
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
let n = 0;
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 11 || f.origin !== 'game' || n++ % 300) continue;
  const t = await g.read(T.RLE2, c.links[c.textureIndex].instance); if (!t) continue;
  const img = decodeRLE2(t.data);
  compare(`EA ${c.name} (orig ${t.data.length} B)`, img, encodeRLE2(img));
}
