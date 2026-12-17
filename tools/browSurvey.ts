// Eyebrow CAS parts (body type 34): their sort layers and blends, to place brows among the makeup layers.
import { gameSources, modSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4')))]);
const count = new Map<string, number>();
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 34) continue;
  const k = `${f.origin} sortLayer ${c.sortLayer} comp ${c.compositionMethod}`;
  count.set(k, (count.get(k) ?? 0) + 1);
}
for (const [k, n] of [...count].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(5), k);
