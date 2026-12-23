// What every CAS-visible glasses-slot part has that ours might lack: flags, tag categories, versions, resource groups.
import { gameSources, modSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const user = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4';
const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(diskFolder(user)))]);
for (const origin of ['game', 'cc'] as const) {
  let n = 0, shown = 0; const cat = new Map<number, number>(), val = new Map<string, number>(), flags = new Map<string, number>(), ver = new Map<number, number>();
  const none70: string[] = [], none109: string[] = [];
  for (const f of g.all(T.CASP)) {
    if (f.origin !== origin) continue;
    let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
    if (c.bodyType !== 11) continue;
    n++;
    const fl = c.paramFlags.toString(16); flags.set(fl, (flags.get(fl) ?? 0) + 1); ver.set(c.version, (ver.get(c.version) ?? 0) + 1);
    if (!(c.paramFlags & 8)) continue; shown++;
    for (const k of new Set(c.tags.map((t) => t.category))) cat.set(k, (cat.get(k) ?? 0) + 1);
    for (const t of c.tags) val.set(t.category + ':' + t.value, (val.get(t.category + ':' + t.value) ?? 0) + 1);
    if (!c.tags.some((t) => t.category === 70)) none70.push(c.name);
    if (!c.tags.length) none109.push(c.name);
    if (origin === 'cc' && /Acc_Lashes/.test(c.name)) console.log('OURS', c.name.replace(/^[^_]+/, '<creator>'), 'v', c.version, 'tags', c.tags.length, 'species', c.species, 'age', c.ageGender.toString(16));
  }
  const top = (m: Map<any, number>, k = 14) => [...m].sort((a, b) => b[1] - a[1]).slice(0, k).map(([a, b]) => a + '×' + b).join(' ');
  console.log(origin, 'glasses', n, 'show-in-CAS', shown, '\n flags', top(flags), '\n versions', top(ver), '\n tag categories', top(cat), '\n values', top(val, 24), '\n without outfit tags(70)', none70.length, none70.slice(0, 4), '\n with no tags', none109.length);
}
