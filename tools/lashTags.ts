// What the fields we left at zero look like on installed CC lashes (Mods folder only).
import { modSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await modSources(diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4')));
const m = new Map<string, number>(); const add = (k: string) => m.set(k, (m.get(k) ?? 0) + 1); let dumped = 0;
for (const f of g.all(T.CASP)) { let c: any; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 11 || !/lash/i.test(c.name) || /Acc_Lashes/.test(c.name)) continue;
  for (const k of ['version', 'sortPriority', 'uvOverride', 'paramFlags', 'ageGender', 'sortLayer', 'compositionMethod', 'regionMapIndex']) add(k + '=' + c[k]);
  if (dumped++ < 1) console.log(JSON.stringify({ ...c, name: 'x' }, (_, v) => (typeof v === 'bigint' ? '' + v : v)).slice(0, 2600)); }
console.log([...m].sort((a, b) => b[1] - a[1]).map(([a, b]) => a + ' ×' + b).join('\n'));
