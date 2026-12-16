import { GameFiles, T } from '../src/ripper/gameFiles';
import { readSave, simName } from '../src/ripper/save';
import { parseCasp, caspMeshes, parseGeom, parseSmod, parseSculpt, parseTone, parseBgeo, parseBond } from '../src/ripper/formats';
import { hex32 } from '../src/ripper/bytes';
import { gameSources } from './gameSources';
import { nodeSource } from './nodeSource';
const DOCS = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4';
const g = await GameFiles.load(await gameSources('C:/Games/The Sims 4', DOCS + '/Mods'));
const save = await readSave(await nodeSource(DOCS + '/saves/Slot_00000002.save'));
const sim = save.sims.find((s) => simName(s) === (process.argv[2] ?? 'Bella Goth'))!;
console.log(simName(sim), 'age', sim.age.toString(16), 'gender', sim.gender.toString(16));
const outfit = sim.outfits[0];
for (const p of outfit.parts) {
  const f = await g.read(T.CASP, p.id);
  if (!f) { console.log('  missing CASP', p.id, 'bt', p.bodyType); continue; }
  const c = parseCasp(f.data);
  if (p.bodyType === 3 || c.bodyType === 3) {
    console.log('  HEAD', c.name, 'v', c.version, 'bt', c.bodyType, 'ag', c.ageGender.toString(16), 'links', c.links.length, g.describe(f));
    for (const k of caspMeshes(c)) {
      const gf = await g.read(k.type, k.instance);
      console.log('   mesh', hex32(k.type), k.instance, gf ? 'found' : 'MISSING');
      if (gf) { const m = parseGeom(gf.data); console.log('    verts', m.positions.length / 3, 'tris', m.indices.length / 3, 'v', m.version, 'shader', hex32(m.shader), 'bones', m.boneHashes.length, 'ids', !!m.vertexIds, 'uv range', Math.min(...m.uvs), Math.max(...m.uvs), 'pos y', Math.min(...m.positions.filter((_, i) => i % 3 === 1)).toFixed(3), Math.max(...m.positions.filter((_, i) => i % 3 === 1)).toFixed(3)); }
    }
  }
}
let s = { bgeo: 0, bond: 0, dmap: 0, missing: 0 };
for (const m of sim.faceModifiers) {
  const f = await g.read(T.SMOD, m.key); if (!f) { s.missing++; continue; }
  const sm = parseSmod(f.data); if (sm.bgeo) s.bgeo++; if (sm.bond) s.bond++; if (sm.dmapShape) s.dmap++;
}
console.log('face modifiers', sim.faceModifiers.length, s);
for (const id of sim.sculpts) {
  const f = await g.read(T.SCULPT, id); if (!f) { console.log(' sculpt missing', id); continue; }
  const sc = parseSculpt(f.data); console.log(' sculpt region', sc.region, 'bgeo', !!sc.bgeo, 'bond', !!sc.bond, 'dmap', !!sc.dmapShape, 'tex', sc.texture && hex32(sc.texture.type));
  if (sc.bgeo) { const b = await g.read(sc.bgeo.type, sc.bgeo.instance); if (b) { const bg = parseBgeo(b.data); console.log('   bgeo base', bg.indexBase, 'count', bg.count, 'vectors', bg.vectors.length/3, 'max', Math.max(...bg.vectors.map(Math.abs)).toFixed(3)); } }
  if (sc.bond) { const b = await g.read(sc.bond.type, sc.bond.instance); if (b) console.log('   bond adjust', parseBond(b.data).length); }
}
const tf = await g.read(T.TONE, sim.skinTone);
if (tf) { const t = parseTone(tf.data); console.log('TONE v', t.version, g.describe(tf), 'hue', t.hue, 'sat', t.saturation, 'op', t.opacity, 'colours', t.colours.map((c) => hex32(c)), 'skin', t.skinTextures, 'overlays', t.overlays.length);
  for (const id of [t.skinTextures[0], ...t.overlays.map((o) => o.texture)].slice(0, 4)) for (const ty of [T.LRLE, T.RLE2, T.DST, T.DDS_RAW]) { const f = g.find(ty, id); if (f) console.log('  tex', id, hex32(ty), f.entry.memSize, g.describe(f)); }
} else console.log('TONE missing', sim.skinTone);
