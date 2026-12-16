// Writes src/data/skintones.json: the base game's skintone swatches (ids, colours,
// undertone group, CAS order, brightness range). Metadata only: no textures.
// Usage: npx tsx tools/buildSkintones.ts "C:/Games/The Sims 4"
import { writeFile } from 'node:fs/promises';
import { GameFiles } from '../src/ripper/gameFiles';
import { listTones } from '../src/ripper/tones';
import { gameSources } from './gameSources';
const g = await GameFiles.load(await gameSources(process.argv[2] ?? 'C:/Games/The Sims 4'));
const tones = (await listTones(g)).map(({ cc, source, ...t }) => t);
await writeFile('src/data/skintones.json', JSON.stringify(tones, null, 0).replace(/\},\{/g, '},\n{') + '\n');
const count = (k: string) => tones.filter((t) => t.group === k).length;
console.log('wrote', tones.length, 'tones: warm', count('warm'), 'neutral', count('neutral'), 'cool', count('cool'), 'misc', count('misc'));
