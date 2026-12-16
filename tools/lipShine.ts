// Full shine-map (specular) links of named EA lipsticks/eyeshadows, to offer as export finishes.
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
const seen = new Set<string>();
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 29 && c.bodyType !== 30) continue;
  const fam = c.name.replace(/_[^_]+$/, '');
  const s = c.specularIndex ? c.links[c.specularIndex] : null;
  const k = fam + (s ? s.instance : '-');
  if (seen.has(k)) continue; seen.add(k);
  console.log(c.bodyType, 'comp' + c.compositionMethod, fam.padEnd(40), s ? `${s.type.toString(16)}:${s.group.toString(16)}:${s.instance}` : 'none');
}
