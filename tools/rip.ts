// Command-line rip: writes <out>/<name>.obj and <name>.png (+ report) for a Sim.
import { writeFileSync } from 'node:fs';
import { GameFiles } from '../src/ripper/gameFiles';
import { readSave, simName } from '../src/ripper/save';
import { ripHead } from '../src/ripper/rip';
import { gameSources } from './gameSources';
import { nodeSource } from './nodeSource';
import { writePng } from './png';
const [out, who = 'Bella Goth', slot = 'Slot_00000002.save'] = process.argv.slice(2);
const DOCS = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4';
let t = performance.now();
const g = await GameFiles.load(await gameSources('C:/Games/The Sims 4', DOCS + '/Mods'));
console.log('indexed', g.packages.length, 'packages in', Math.round(performance.now() - t), 'ms');
const save = await readSave(await nodeSource(DOCS + '/saves/' + slot));
const sim = save.sims.find((s) => simName(s) === who)!;
t = performance.now();
const r = await ripHead(g, sim, (m) => console.log(' -', m));
console.log('ripped in', Math.round(performance.now() - t), 'ms');
const file = who.replace(/\W+/g, '_');
const lines: string[] = [];
let base = 1;
for (const m of r.meshes) {
  lines.push(`o ${m.name}`);
  for (let i = 0; i < m.positions.length; i += 3) lines.push(`v ${m.positions[i]} ${m.positions[i + 1]} ${m.positions[i + 2]}`);
  for (let i = 0; i < m.uvs.length; i += 2) lines.push(`vt ${m.uvs[i]} ${1 - m.uvs[i + 1]}`);
  for (let i = 0; i < m.normals.length; i += 3) lines.push(`vn ${m.normals[i]} ${m.normals[i + 1]} ${m.normals[i + 2]}`);
  for (let i = 0; i < m.indices.length; i += 3) { const f = [0, 1, 2].map((k) => m.indices[i + k] + base); lines.push(`f ${f.map((x) => `${x}/${x}/${x}`).join(' ')}`); }
  base += m.positions.length / 3;
}
writeFileSync(`${out}/${file}.obj`, lines.join('\n'));
if (r.skin) writePng(`${out}/${file}.png`, r.skin);
console.log(JSON.stringify(r.report, null, 1));
