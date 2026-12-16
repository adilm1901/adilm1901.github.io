// Survey: index every game package and count the resource types the ripper needs.
import { readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { Package } from '../src/ripper/dbpf';
import { nodeSource } from './nodeSource';

const GAME = process.argv[2] ?? 'C:/Games/The Sims 4';
const TYPES: Record<number, string> = {
  0x034aeecb: 'CASP', 0x015a1849: 'GEOM', 0x0354796a: 'TONE', 0xc5f6763e: 'SMOD', 0x9d1ab874: 'Sculpt',
  0x067caa11: 'BGEO', 0x0355e0a6: 'BOND', 0xdb43e069: 'DMap', 0x8eaf13de: 'RIG',
  0x00b2d882: 'DST/DDS', 0x3453cf95: 'RLE2', 0x2bc04edf: 'LRLE', 0xb6c8b6a0: 'DDSraw', 0xac16fbec: 'RMap',
};
const want = new Set(Object.keys(TYPES).map(Number));
const files: string[] = [];
for (const dir of ['Data/Client', 'Delta']) {
  const walk = async (d: string) => {
    for (const e of await readdir(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/^Client(Full|Delta)Build\d+\.package$/i.test(e.name)) files.push(p);
    }
  };
  await walk(join(GAME, dir));
}
for (const e of await readdir(GAME, { withFileTypes: true })) {
  if (e.isDirectory() && /^(EP|GP|SP|FP)\d+$/.test(e.name)) {
    for (const f of await readdir(join(GAME, e.name))) if (/^Client(Full|Delta)Build\d+\.package$/i.test(f)) files.push(join(GAME, e.name, f));
  }
}
const t0 = performance.now();
const counts: Record<string, number> = {};
const comp: Record<string, number> = {};
let total = 0;
for (const f of files) {
  const pkg = await Package.open(await nodeSource(f), want);
  for (const e of pkg.entries) {
    counts[TYPES[e.type]] = (counts[TYPES[e.type]] ?? 0) + 1;
    comp[e.compression.toString(16)] = (comp[e.compression.toString(16)] ?? 0) + 1;
  }
  total += pkg.entries.length;
}
console.log(`${files.length} packages, ${total} wanted entries in ${Math.round(performance.now() - t0)} ms`);
console.log(counts, 'compression:', comp);
