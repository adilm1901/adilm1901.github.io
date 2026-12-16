// Proves the CASP writer: read every CAS part in the game (and CC), write it back, compare bytes.
import { gameSources, modSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp, writeCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4')))]);
const stats: Record<string, number> = {};
const fails: string[] = [];
for (const f of g.all(T.CASP)) {
  let data: Uint8Array;
  try { data = await f.pkg.read(f.entry); } catch { stats.unreadable = (stats.unreadable ?? 0) + 1; continue; }
  const key = `${f.origin} v${new DataView(data.buffer, data.byteOffset).getUint32(0, true)}`;
  try {
    const out = writeCasp(readCasp(data));
    let same = out.length === data.length;
    for (let i = 0; same && i < out.length; i++) if (out[i] !== data[i]) same = false;
    stats[`${key} ${same ? 'same' : 'DIFF'}`] = (stats[`${key} ${same ? 'same' : 'DIFF'}`] ?? 0) + 1;
    if (!same && fails.length < 5) { let i = 0; while (i < out.length && out[i] === data[i]) i++; fails.push(`${key} ${f.entry.instance} lens ${data.length}/${out.length} first diff at ${i}`); }
  } catch (e) { stats[`${key} ERROR`] = (stats[`${key} ERROR`] ?? 0) + 1; if (fails.length < 5) fails.push(`${key} ${(e as Error).message}`); }
}
console.log(Object.entries(stats).sort()); console.log(fails);
