import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { parseCasp } from '../src/ripper/formats';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
const by = new Map<number, { names: string[]; n: number; ver: Map<number, number>; sort: Map<number, number>; comp: Map<number, number>; ag: Map<string, number>; tex: Map<string, number>; nlinks: Map<number, number> }>();
const inc = <K,>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
const top = <K,>(m: Map<K, number>) => [...m].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, v]) => `${k}×${v}`).join(' ');
for (const f of g.all(T.CASP)) {
  let c; try { c = parseCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType < 28 || c.bodyType > 100) continue;
  let b = by.get(c.bodyType); if (!b) by.set(c.bodyType, (b = { names: [], n: 0, ver: new Map(), sort: new Map(), comp: new Map(), ag: new Map(), tex: new Map(), nlinks: new Map() }));
  b.n++; if (b.names.length < 3) b.names.push(c.name);
  inc(b.ver, c.version); inc(b.sort, c.sortLayer); inc(b.comp, c.compositionMethod); inc(b.ag, c.ageGender.toString(16)); inc(b.tex, (c.links[c.textureIndex]?.type ?? 0).toString(16)); inc(b.nlinks, c.links.length);
}
for (const [bt, b] of [...by].sort((a, b) => a[0] - b[0])) console.log(`bt ${bt} n ${b.n} [${b.names.join(', ')}]\n   ver ${top(b.ver)} | sort ${top(b.sort)} | comp ${top(b.comp)} | ag ${top(b.ag)} | tex ${top(b.tex)} | links ${top(b.nlinks)}`);
