// How do EA and CC lipsticks differ: blend (CompositionMethod), shine map link, and texture opacity?
import { gameSources, modSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { readImage } from '../src/ripper/rip';
import { diskFolder } from './pipeline-folder';
const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4')))]);
const groups = new Map<string, { n: number; core: number[]; mean: number[]; names: string[] }>();
const sampled = new Map<string, number>();
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 29) continue;
  const spec = c.specularIndex ? c.links[c.specularIndex] : null;
  const key = `${f.origin} comp${c.compositionMethod} ${spec ? 'shine:' + spec.instance.slice(-6) : 'no-shine'}`;
  let gr = groups.get(key); if (!gr) groups.set(key, (gr = { n: 0, core: [], mean: [], names: [] }));
  gr.n++;
  if ((sampled.get(key) ?? 0) >= 12) continue;
  const tex = c.links[c.textureIndex];
  const img = tex ? await readImage(g, tex.instance) : null;
  if (!img) continue;
  sampled.set(key, (sampled.get(key) ?? 0) + 1);
  const a: number[] = [];
  for (let i = 3; i < img.img.rgba.length; i += 4) if (img.img.rgba[i] > 8) a.push(img.img.rgba[i]);
  a.sort((x, y) => x - y);
  gr.core.push(a[Math.floor(a.length * 0.9)] ?? 0);
  gr.mean.push(a.reduce((s, x) => s + x, 0) / (a.length || 1));
  if (gr.names.length < 3) gr.names.push(c.name.slice(0, 40));
}
for (const [k, v] of [...groups].sort()) console.log(k.padEnd(34), 'parts', String(v.n).padEnd(5), 'alpha 90th pct', v.core.map((x) => x).join(','), '| mean', v.mean.map((x) => x.toFixed(0)).join(','), '|', v.names.join('; '));
