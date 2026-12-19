// Inside one CC lash mesh: RCOL key table, MTNF material params, vertex format, bone names (from EA's rig).
import { Package } from '../src/ripper/dbpf';
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { fnv64 } from '../src/ripper/bytes';
import { parseRig } from '../src/ripper/formats';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
const g = await GameFiles.load(await gameSources(diskFolder('C:/Games/The Sims 4')));
const rig = parseRig((await g.read(T.RIG, fnv64('auRig')))!.data);
const boneName = new Map(rig.map((b) => [b.hash >>> 0, b.name]));
const p = await Package.open(await nodeSource(dir + (process.argv[2] ?? 'MMSIMS Eyelash v7 Glasses.package')));
const d = await p.read(p.entries.find((e) => e.type === 0x015a1849)!);
const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
let o = 0; const i32 = () => { const x = v.getInt32(o, true); o += 4; return x; }; const u32 = () => { const x = v.getUint32(o, true); o += 4; return x; };
const rcolVer = i32(), pub = i32(), idx3 = i32(), ext = i32(), int = i32();
const keys = []; for (let k = 0; k < int + ext; k++) { const inst = v.getBigUint64(o, true); const type = v.getUint32(o + 8, true); const group = v.getUint32(o + 12, true); o += 16; keys.push(`${type.toString(16)}:${group.toString(16)}:${inst.toString(16)}`); }
const chunkPos = u32(), chunkSize = u32();
console.log('RCOL', { rcolVer, pub, idx3, ext, int, keys, chunkPos, chunkSize, total: d.length });
o = chunkPos + 4; const ver = i32(); const tgiOff = i32(), tgiSize = i32(); const shader = u32(); const mtnfSize = i32();
console.log('GEOM v', ver, 'tgiOff', tgiOff, 'tgiSize', tgiSize, 'shader', shader.toString(16), 'mtnfSize', mtnfSize);
const m0 = o;
console.log('MTNF magic', String.fromCharCode(...d.subarray(o, o + 4)), 'zero', v.getInt32(o + 4, true), 'dataSize', v.getInt32(o + 8, true), 'count', v.getInt32(o + 12, true));
const cnt = v.getInt32(o + 12, true); o += 16;
for (let k = 0; k < cnt; k++) {
  const name = v.getUint32(o, true), type = v.getUint32(o + 4, true), size = v.getUint32(o + 8, true), off = v.getUint32(o + 12, true); o += 16;
  const at = m0 + off;
  const vals = type === 1 ? Array.from({ length: size }, (_, j) => v.getFloat32(at + j * 4, true).toFixed(4)) : Array.from({ length: size }, (_, j) => v.getUint32(at + j * 4, true).toString(16));
  console.log(`  param ${name.toString(16)} type ${type} size ${size} off ${off}: ${vals.join(' ')}`);
}
o = m0 + mtnfSize;
console.log('mergeGroup', i32(), 'sortOrder', i32(), 'verts', i32());
const fc = i32(); const fmts = []; for (let k = 0; k < fc; k++) { fmts.push([i32(), i32(), d[o]]); o++; } console.log('formats [type,sub,size]', JSON.stringify(fmts));
// tail: bones
const tail = d.subarray(chunkPos + tgiOff, chunkPos + tgiOff + 4 + 16 * 4);
console.log('TGI list at end count', v.getInt32(chunkPos + tgiOff + 8, true));
import { parseGeom } from '../src/ripper/formats';
const geo = parseGeom(d);
console.log('bones', geo.boneHashes.map((h) => boneName.get(h >>> 0) ?? h.toString(16)).join(', '));
// Per-bone weight share, and which vertices (by height) each lid bone drives
const share = new Map<string, number>();
for (let i = 0; i < geo.positions.length / 3; i++) for (let k = 0; k < 4; k++) { const w = geo.boneWeight![i * 4 + k]; if (w) { const n = boneName.get(geo.boneHashes[geo.boneIdx![i * 4 + k]] >>> 0) ?? '?'; share.set(n, (share.get(n) ?? 0) + w); } }
console.log('weight share', Object.fromEntries([...share].map(([k, w]) => [k, +w.toFixed(1)])));
console.log('uv range', Math.min(...geo.uvs), Math.max(...geo.uvs), 'tags sample', [...new Set(Array.from(geo.tags ?? []))].slice(0, 5).map((t) => t.toString(16)));
// The GEOM's own texture key list (what the material's texture params index into)
{
  const at = chunkPos + 4 + 8 + tgiOff; // tgiOff counts from after the version field
  for (const base of [chunkPos + tgiOff, chunkPos + 8 + tgiOff, chunkPos + 12 + tgiOff]) {
    const n = v.getInt32(base, true);
    if (n > 0 && n < 10) { const ks = []; for (let k = 0; k < n; k++) { const q = base + 4 + k * 16; ks.push(`${v.getUint32(q, true).toString(16)}:${v.getUint32(q + 4, true).toString(16)}:${v.getBigUint64(q + 8, true).toString(16)}`); } console.log('GEOM TGI list @', base - chunkPos, ks); }
  }
  void at;
}
// Name the material params: FNV-32 of known Sims 4 shader parameter names.
import { fnv32 } from '../src/ripper/bytes';
const names = ['DiffuseMap', 'NormalMap', 'SpecularMap', 'AlphaMap', 'EmissionMap', 'AmbientOcclusionMap', 'Diffuse', 'Specular', 'Shininess', 'Transparency', 'AlphaMaskThreshold', 'DiffuseUVScale', 'NormalUVScale', 'SpecularUVScale', 'EmissiveMap', 'Emission', 'AlphaBlend', 'SpecularScale', 'GlassShaderID', 'NormalMapScale', 'tintColor', 'TintColor', 'Tint', 'Reflective', 'ReflectivePower', 'SimGlass', 'SimSkin', 'Phong', 'RevealMap', 'MaskMap', 'DirtLayer', 'ParticleMap', 'IsTransparent', 'Alpha', 'AlphaTest', 'AlphaMaskBias', 'BumpMap', 'Normal', 'EnvMapScale', 'GlossMap', 'Gloss', 'BloomFactor', 'EmissionScale', 'RimLight', 'TexMap', 'texMap', 'samplerDiffuseMap'];
const known = new Map(names.map((n) => [fnv32(n) >>> 0, n]));
console.log('names:', ['4a5daa3', 'c3faac4f', '6cc0fd85', '3bd441a0', 'daa9532d', '3c45e334', '8286d3ec', 'ba2d1ab9', '73c9923e', '29bcdd1f', 'f755f7ff', 'ff29e4b9', 'ad528a60', '5d22fd3', '637daa05', '2ce11842', '6e56548a', '5eda9cde', '548394b9'].map((h) => `${h}=${known.get(parseInt(h, 16)) ?? fnv32lower(h)}`).join(' '));
function fnv32lower(h: string) { for (const n of names) if ((fnv32(n.toLowerCase()) >>> 0) === parseInt(h, 16)) return n + '(lc)'; return '?'; }
