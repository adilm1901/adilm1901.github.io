import { GameFiles, T } from '../src/ripper/gameFiles';
import { readSave, simName } from '../src/ripper/save';
import { parseSculpt, parseTone } from '../src/ripper/formats';
import { decodeLRLE, decodeDDS } from '../src/ripper/textures';
import { hex32 } from '../src/ripper/bytes';
import { gameSources } from './gameSources';
import { nodeSource } from './nodeSource';
import { writePng } from './png';
const OUT = process.argv[2];
const DOCS = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4';
const g = await GameFiles.load(await gameSources('C:/Games/The Sims 4', DOCS + '/Mods'));
const save = await readSave(await nodeSource(DOCS + '/saves/Slot_00000002.save'));
const sim = save.sims.find((s) => simName(s) === 'Bella Goth')!;
for (const id of sim.sculpts) {
  const f = await g.read(T.SCULPT, id); if (!f) { console.log(' sculpt missing', id); continue; }
  const sc = parseSculpt(f.data); console.log(' sculpt', id, 'region', sc.region, 'bgeo', !!sc.bgeo, 'bond', !!sc.bond, 'dmap', !!sc.dmapShape, 'tex', sc.texture && hex32(sc.texture.type));
}
const tone = parseTone((await g.read(T.TONE, sim.skinTone))!.data);
let t0 = performance.now();
const skin = decodeLRLE((await g.read(T.LRLE, tone.skinTextures[0]))!.data);
console.log('skin', skin.width, skin.height, Math.round(performance.now() - t0), 'ms');
writePng(OUT + '/skin.png', skin);
const ov = await g.read(T.DDS_RAW, tone.overlays[0].texture);
if (ov) { const img = decodeDDS(ov.data); console.log('overlay dds', img.width, img.height); writePng(OUT + '/overlay.png', img); }
// Detail textures SimRipper composites under the skin (YA female neutral + overlay)
for (const id of ['36c865290b1f4e79', '0a136ca1147b1772']) for (const ty of [T.LRLE, T.RLE2, T.DST, T.DDS_RAW, T.RLES]) { const f = g.find(ty, id); if (f) console.log(' detail', id, hex32(ty), f.entry.memSize); }
const d = await g.read(T.DST, '36c865290b1f4e79');
if (d) { const img = decodeDDS(d.data); console.log('detail', img.width, img.height); writePng(OUT + '/detail.png', img); }
const lr = await g.read(T.LRLE, '36c865290b1f4e79'); if (lr) writePng(OUT + '/detail.png', decodeLRLE(lr.data));
