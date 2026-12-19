// Where eye accessories' UVs (and painted texels) sit in the shared 1024x2048 CAS texture space.
import { Package } from '../src/ripper/dbpf';
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { parseGeom } from '../src/ripper/formats';
import { decodeRLE2 } from '../src/ripper/textures';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const box = (uv: Float32Array) => { let a = [1e9, 1e9, -1e9, -1e9]; for (let i = 0; i < uv.length; i += 2) a = [Math.min(a[0], uv[i]), Math.min(a[1], uv[i + 1]), Math.max(a[2], uv[i]), Math.max(a[3], uv[i + 1])]; return a.map((x) => x.toFixed(3)).join(','); };
const texBox = (d: Uint8Array) => { const im = decodeRLE2(d); let a = [1e9, 1e9, -1, -1]; for (let y = 0; y < im.height; y++) for (let x = 0; x < im.width; x++) if (im.rgba[(y * im.width + x) * 4 + 3] > 8) a = [Math.min(a[0], x), Math.min(a[1], y), Math.max(a[2], x), Math.max(a[3], y)]; return `${im.width}x${im.height} opaque px ${a.join(',')}`; };
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
for (const name of ['MMSIMS Eyelash v7 Glasses.package', 'obscurus_3D_eyelashes_N1.package', '[Kijiko]_eyelash_YF_mesh1.package', 'Twistedcat_Lashes_NO1.package']) {
  const p = await Package.open(await nodeSource(dir + name));
  const geoms = p.entries.filter((e) => e.type === T.GEOM);
  const tex = p.entries.find((e) => e.type === T.RLE2);
  const g0 = parseGeom(await p.read(geoms[0]));
  console.log(name, 'geoms', geoms.length, 'uv0', box(g0.uvs), tex ? texBox(await p.read(tex)) : 'no RLE2', 'types', [...new Set(p.entries.map((e) => e.type.toString(16)))].join(' '));
}
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
let n = 0;
for (const f of g.all(T.CASP)) {
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.bodyType !== 11 || f.origin !== 'game' || n % 150) { if (c.bodyType === 11 && f.origin === 'game') n++; continue; }
  n++;
  const lod0 = c.lods.find((l) => l.lod === 0); if (!lod0) continue;
  const gf = await g.read(T.GEOM, c.links[lod0.indexes[0]].instance); if (!gf) continue;
  const tx = await g.read(T.RLE2, c.links[c.textureIndex].instance);
  console.log('EA', c.name, 'uv0', box(parseGeom(gf.data).uvs), tx ? texBox(tx.data) : '');
}
