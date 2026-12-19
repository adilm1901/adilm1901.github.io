// What's inside CC lash packages: CAS slot, meshes (shader, vertex formats, bones, size), textures.
import { readdirSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { parseGeom } from '../src/ripper/formats';
import { readCasp } from '../src/pack/casp';
import { fnv32 } from '../src/ripper/bytes';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
// Bone names to recognise in the hash lists (FNV-32 of the name).
const BONES = ['b__Head__', 'b__LE_UpperLid__', 'b__RE_UpperLid__', 'b__LE_LowerLid__', 'b__RE_LowerLid__', 'b__LE_Eye__', 'b__RE_Eye__', 'b__LE_UpperLid_Mid__', 'b__RE_UpperLid_Mid__', 'b__CAS_LE_UpperLid__', 'b__CAS_RE_UpperLid__', 'b__CAS_LE_Eye__', 'b__CAS_RE_Eye__', 'b__LE_Brow__', 'b__RE_Brow__'];
const name = new Map(BONES.map((b) => [fnv32(b.toLowerCase()) >>> 0, b]));
const files = process.argv[2] ? [process.argv[2]] : readdirSync(dir).filter((f) => /lash/i.test(f) && !/filler/i.test(f));
for (const f of files) {
  const p = await Package.open(await nodeSource(dir + f));
  const types = new Map<string, number>();
  for (const e of p.entries) types.set(e.type.toString(16), (types.get(e.type.toString(16)) ?? 0) + 1);
  console.log('\n==', f, Object.fromEntries(types));
  for (const e of p.entries.filter((e) => e.type === 0x034aeecb).slice(0, 1)) {
    const c = readCasp(await p.read(e));
    console.log(` CASP v${c.version} "${c.name}" bt ${c.bodyType} sortLayer ${c.sortLayer} comp ${c.compositionMethod} ag ${c.ageGender.toString(16)} flags ${c.paramFlags?.toString(16)} lods ${JSON.stringify(c.lods)} tex ${c.textureIndex} spec ${c.specularIndex} links ${c.links.map((l) => l.type.toString(16)).join(',')}`);
  }
  for (const e of p.entries.filter((e) => e.type === 0x015a1849).slice(0, 2)) {
    const d = await p.read(e);
    const g = parseGeom(d);
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (let i = 0; i < g.positions.length; i += 3) { x0 = Math.min(x0, g.positions[i]); x1 = Math.max(x1, g.positions[i]); y0 = Math.min(y0, g.positions[i + 1]); y1 = Math.max(y1, g.positions[i + 1]); z0 = Math.min(z0, g.positions[i + 2]); z1 = Math.max(z1, g.positions[i + 2]); }
    console.log(` GEOM v${g.version} shader ${g.shader.toString(16)} verts ${g.positions.length / 3} tris ${g.indices.length / 3} box x ${x0.toFixed(3)}..${x1.toFixed(3)} y ${y0.toFixed(3)}..${y1.toFixed(3)} z ${z0.toFixed(3)}..${z1.toFixed(3)} uv1 ${!!g.uv1} tags ${!!g.tags}`);
    console.log('   bones', g.boneHashes.map((h) => name.get(h >>> 0) ?? h.toString(16)).join(' '));
  }
}
