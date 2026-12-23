// Each field of our lash CAS part: how many installed CC glasses-slot parts share its value (Mods folder only, so it's quick).
import { modSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await modSources(diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4')));
const all: any[] = [];
for (const f of g.all(T.CASP)) { try { const c = readCasp(await f.pkg.read(f.entry)); if (c.bodyType === 11) all.push(c); } catch { /* not ours to judge */ } }
const ours = all.find((c) => /Acc_Lashes/.test(c.name)), rest = all.filter((c) => c !== ours);
const str = (v: unknown) => JSON.stringify(v instanceof Uint8Array ? [...v] : v);
for (const k of Object.keys(ours)) {
  if (['name', 'outfitId', 'links', 'colours', 'tags'].includes(k)) continue;
  const m = new Map<string, number>(); for (const c of rest) m.set(str(c[k]), (m.get(str(c[k])) ?? 0) + 1);
  const same = m.get(str(ours[k])) ?? 0;
  if (same < rest.length * 0.1) console.log(k, 'ours', str(ours[k]), 'shared by', same, '/', rest.length, 'common:', [...m].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([v, n]) => v.slice(0, 90) + ' ×' + n).join(' | '));
}
const lash = rest.filter((c) => /lash/i.test(c.name)); const tags = new Map<string, number>();
for (const c of lash) for (const t of c.tags) { const s = t.category + ':' + t.value; tags.set(s, (tags.get(s) ?? 0) + 1); }
console.log('CC lash parts', lash.length, [...tags].sort((a, b) => b[1] - a[1]).slice(0, 34).map(([a, b]) => a + '×' + b).join(' '));
