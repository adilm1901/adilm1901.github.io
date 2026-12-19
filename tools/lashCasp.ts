// Full CAS part fields: a CC lash next to an EA pair of glasses (what a lash CASP needs).
import { Package } from '../src/ripper/dbpf';
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp, CASP_TYPE } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const show = (label: string, c: object) => console.log(label, JSON.stringify(c, (k, v) => (v instanceof Uint8Array ? `[${[...v].join(',')}]` : typeof v === 'number' && v > 9999 ? '0x' + v.toString(16) : v)));
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
const p = await Package.open(await nodeSource(dir + (process.argv[2] ?? 'MMSIMS Eyelash v7 Glasses.package')));
show('CC', readCasp(await p.read(p.entries.find((e) => e.type === CASP_TYPE)!)));
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType === 11 && f.origin === 'game' && c.name.startsWith('yfAcc_Glasses')) { show('EA', c); break; }
}
