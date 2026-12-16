// Proves the LRLE encoder and package writer: encode real game textures, decode with the reader that reads game files.
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readImage } from '../src/ripper/rip';
import { decodeLRLE } from '../src/ripper/textures';
import { encodeLRLE } from '../src/pack/lrle';
import { writePackage } from '../src/pack/dbpf';
import { Package, fileSource } from '../src/ripper/dbpf';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
// a few makeup textures (EA RLE2), a skin detail and a skintone
const ids = ['85caafada12350d1'];
const picks = g.all(T.RLE2).slice(0, 4000).filter((_, i) => i % 800 === 0).map((f) => f.entry.instance);
for (const id of [...picks, '0000000000000000']) {
  const src = id === '0000000000000000' ? { img: { width: 1024, height: 2048, rgba: new Uint8ClampedArray(1024 * 2048 * 4).map((_, i) => (i % 4 === 3 ? (i >> 9) & 255 : (i * 7) & 255)) } } : await readImage(g, id);
  if (!src) continue;
  const t0 = performance.now();
  const enc = encodeLRLE(src.img);
  const dec = decodeLRLE(enc);
  let bad = 0;
  for (let i = 0; i < dec.rgba.length; i += 4) {
    const a = src.img.rgba[i + 3];
    if (dec.rgba[i + 3] !== a || (a && (dec.rgba[i] !== src.img.rgba[i] || dec.rgba[i + 1] !== src.img.rgba[i + 1] || dec.rgba[i + 2] !== src.img.rgba[i + 2]))) bad++;
  }
  console.log(id, `${src.img.width}x${src.img.height}`, 'lrle', enc.length, 'bytes', 'mismatched px', bad, Math.round(performance.now() - t0), 'ms');
}
void ids;
const pkg = await writePackage([{ type: 0x2bc04edf, group: 0x80000000, instance: '0123456789abcdef', data: encodeLRLE((await readImage(g, picks[0]))!.img) }]);
const back = await Package.open(fileSource(new File([pkg], 'test.package')));
const e = back.entries[0];
console.log('package', pkg.length, 'bytes', e.type.toString(16), e.group.toString(16), e.instance, 'decodes', decodeLRLE(await back.read(e)).width);
