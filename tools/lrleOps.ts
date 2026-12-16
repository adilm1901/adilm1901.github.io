// Which LRLE V002 ops do real (Sims 4 Studio) textures use, and how do they differ from ours?
import { readdirSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
const stats: Record<string, number> = {};
const inc = (k: string, n = 1) => (stats[k] = (stats[k] ?? 0) + n);
let files = 0, textures = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith('.package'))) {
  if (textures > 60) break;
  const p = await Package.open(await nodeSource(dir + f)).catch(() => null);
  if (!p) continue;
  const es = p.entries.filter((e) => e.type === 0x2bc04edf).slice(0, 2);
  if (!es.length) continue;
  files++;
  for (const e of es) {
    const d = await p.read(e);
    const v = new DataView(d.buffer, d.byteOffset);
    if (v.getUint32(4, true) !== 0x32303056) { inc('version V001'); continue; }
    textures++;
    const mips = v.getUint32(12, true);
    let pos = 16 + mips * 4;
    const pal = v.getUint32(pos, true); pos += 4 + pal * 4;
    inc('palette entries', pal);
    const end = mips > 1 ? pos + v.getUint32(20, true) : d.length;
    let p2 = pos;
    const run = (shift: number) => { let c = (d[p2] & 0x7f) >> shift; let s = 7 - shift; let cont = 0; while (d[p2] & 0x80) { p2++; c += (d[p2] & 0x7f) << s; s += 7; cont++; } return { c, cont }; };
    while (p2 < end) {
      const op = d[p2];
      if ((op & 3) === 3) { const { c } = run(2); p2++; p2 += 4 * c; inc('op3 literal'); inc('op3 px', c); }
      else if ((op & 7) === 6) { const { c } = run(3); p2++; p2 += 4; inc('op6 repeat literal'); }
      else if ((op & 3) === 1) { const { c } = run(2); p2++; for (let i = 0; i < c; i++) { while (d[p2] & 0x80) p2++; p2++; } inc('op1 palette list'); inc('op1 px', c); }
      else if ((op & 7) === 2) { const { c } = run(3); p2 += 2; inc('op2 repeat pal8'); inc('op2 px', c); }
      else if ((op & 7) === 4) { const { c } = run(3); p2 += 3; inc('op4 repeat pal16'); inc('op4 px', c); }
      else { inc('UNKNOWN op ' + (op & 7)); break; }
    }
  }
}
console.log('files', files, 'textures', textures, stats);
