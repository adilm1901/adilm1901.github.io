// Lists the Sims in a save file (test for protobuf + save reader).
import { readSave, simName, ageName, isHuman } from '../src/ripper/save';
import { nodeSource } from './nodeSource';
const path = process.argv[2];
const save = await readSave(await nodeSource(path));
console.log(save.name, '-', save.sims.length, 'sims');
for (const s of save.sims.filter(isHuman).slice(0, 12)) {
  console.log(`${simName(s).padEnd(26)} ${ageName(s).padEnd(12)} ${s.gender === 0x2000 ? 'F' : 'M'} tone ${s.skinTone} sculpts ${s.sculpts.length} faceMods ${s.faceModifiers.length} outfits ${s.outfits.length} parts0 ${s.outfits[0]?.parts.length} bt ${s.outfits[0]?.parts.map(p=>p.bodyType).join(',')}`);
}
