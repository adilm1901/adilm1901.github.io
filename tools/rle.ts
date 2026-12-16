import { GameFiles, T } from '../src/ripper/gameFiles';
import { decodeRLE2, decodeDDS } from '../src/ripper/textures';
import { gameSources } from './gameSources';
import { writePng } from './png';
const OUT = process.argv[2];
const g = await GameFiles.load(await gameSources('C:/Games/The Sims 4'));
const id = 'a4f4ecd610ff3176';
const a = decodeRLE2((await g.read(T.RLE2, id))!.data);
const b = decodeDDS((await g.read(T.DDS_RAW, id))!.data);
let diff = 0, n = 0; for (let i = 0; i < a.rgba.length; i++) { const d = Math.abs(a.rgba[i] - b.rgba[i]); if (i % 4 === 3 || b.rgba[i - (i % 4) + 3] > 0) { diff += d; n++; } }
console.log('rle2', a.width, a.height, 'vs dds', b.width, b.height, 'mean abs diff', (diff / n).toFixed(2));
writePng(OUT + '/rle2.png', a);
