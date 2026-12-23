// The "Try on installed CC" list, from disk: how many items per slot, how long it takes, and whether textures decode.
import { modSources } from '../src/ripper/folders';
import { GameFiles } from '../src/ripper/gameFiles';
import { ccTexture, listCcItems } from '../src/ripper/ccParts';
import { diskFolder } from './pipeline-folder';
const t0 = Date.now(), lap = () => ((Date.now() - t0) / 1000).toFixed(1) + ' s';
const g = await GameFiles.load(await modSources(diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4')));
console.log('packages', g.packages.length, lap());
const items = await listCcItems(g);
console.log('items', items.length, 'swatches', items.reduce((n, i) => n + i.swatches.length, 0), lap());
const per = new Map<string, number>(), methods = new Map<string, number>();
for (const i of items) { per.set(i.slotLabel, (per.get(i.slotLabel) ?? 0) + 1); const k = i.slotLabel + ' blend ' + i.swatches[0].method; methods.set(k, (methods.get(k) ?? 0) + 1); }
console.log([...per].join(' | '), '\n', [...methods].join(' | '));
let ok = 0, bad = 0; const sizes = new Set<string>();
for (let i = 0; i < items.length; i += Math.max(1, Math.floor(items.length / 60))) { const t = await ccTexture(g, items[i].swatches[0]).catch(() => null); if (t) { ok++; sizes.add(t.width + 'x' + t.height); } else bad++; }
console.log('sampled textures ok', ok, 'missing', bad, [...sizes], lap());
