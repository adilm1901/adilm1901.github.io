/**
 * GEOM writer (type 0x015A1849, version 14): a skinned CAS mesh, wrapped in
 * an RCOL container, the way EA's SimGlass glasses are stored:
 *
 *   RCOL: version 3, 1 internal key (this mesh), chunk position + size
 *   "GEOM" v14 | offset+size of the texture-key list | shader | MTNF material
 *   merge group, sort order, vertex count, vertex format, vertices
 *   1 sub-mesh, u16 indices | UV stitches, 0 seam stitches, 0 slot rays
 *   bone hashes | texture-key list (what the material's texture params index)
 *
 * Vertex format = EA's for glasses: position, normal, uv0 (texture), uv1
 * (where the face's displacement maps are sampled), tag, 4 bone indices,
 * 4 bone weights (bytes), tangent. ripper/formats.ts parseGeom reads it back.
 */
import { Writer } from './writer';

export const GEOM_TYPE = 0x015a1849;
export const SIM_GLASS = 0x5eda9cde;

export interface GeomKey {
  type: number;
  group: number;
  instance: string;
}

export type MtnfParam = { name: number; floats: number[] } | { name: number; texture: number; keyed?: boolean };

export interface GeomData {
  /** This mesh's own key (RCOL lists it). */
  self: GeomKey;
  shader: number;
  params: MtnfParam[];
  /** Textures the material's texture params point at, by index. */
  textures: GeomKey[];
  positions: Float32Array | number[];
  normals: Float32Array | number[];
  uv0: Float32Array | number[];
  uv1: Float32Array | number[];
  tags: Uint32Array | number[];
  /** 4 per vertex: index into `bones`. */
  boneIdx: Uint8Array | number[];
  /** 4 per vertex, 0–255, each vertex summing to 255. */
  boneWeight: Uint8Array | number[];
  tangents: Float32Array | number[];
  indices: Uint16Array | number[];
  /** FNV-32 hashes of bone names. */
  bones: number[];
  /**
   * List each vertex's uv1 as a UV stitch too, twice, as glasses and CC lashes
   * do for vertices that share a spot (ours all do: every ribbon has a back).
   */
  stitchUv1?: boolean;
}

/** SimGlass material, as on EA's glasses (FNV-32 names; unnamed ones are EA's defaults). */
export function simGlassParams(): MtnfParam[] {
  return [
    { name: 0x04a5daa3, floats: [0, 0, 0] },
    { name: 0xc3faac4f, texture: 0 }, // AlphaMap
    { name: 0x6cc0fd85, texture: 0 }, // DiffuseMap
    { name: 0x3bd441a0, floats: [0, 0, 0] }, // Emission
    { name: 0xdaa9532d, floats: [1] },
    { name: 0x3c45e334, floats: [1] }, // NormalMapScale
    { name: 0x8286d3ec, floats: [0] },
    { name: 0xba2d1ab9, floats: [1, 1] }, // NormalUVScale
    { name: 0x73c9923e, floats: [0, 0, 0] }, // Reflective
    { name: 0x29bcdd1f, floats: [0.5] },
    { name: 0xf755f7ff, floats: [20] }, // Shininess
    { name: 0xff29e4b9, floats: [1, 1] },
    { name: 0xad528a60, texture: 1, keyed: true }, // SpecularMap
    { name: 0x05d22fd3, floats: [1] }, // Transparency
    { name: 0x637daa05, floats: [1, 1, 1, 1] }, // Diffuse
    { name: 0x2ce11842, floats: [1, 1, 1] }, // Specular
  ];
}

function writeMtnf(w: Writer, params: MtnfParam[]): void {
  const start = w.pos;
  for (const c of 'MTNF') w.u8(c.charCodeAt(0));
  w.i32(0);
  const dataSizeAt = w.pos;
  w.i32(0);
  w.i32(params.length);
  const dataStart = 16 + params.length * 16;
  let off = dataStart;
  for (const p of params) {
    const size = 'floats' in p ? p.floats.length : 4;
    w.u32(p.name);
    w.u32('floats' in p ? 1 : p.keyed ? 0x10004 : 4);
    w.u32(size);
    w.u32(off);
    off += size * 4;
  }
  for (const p of params) {
    if ('floats' in p) for (const f of p.floats) w.f32(f);
    else for (const v of [p.texture, 0, 0, 0]) w.u32(v);
  }
  w.patchU32(dataSizeAt, w.pos - start - dataStart);
}

const FORMATS: [number, number, number][] = [
  [1, 1, 12], // position
  [2, 1, 12], // normal
  [3, 1, 8], // uv0
  [3, 1, 8], // uv1
  [7, 3, 4], // tag
  [4, 2, 4], // bone indices
  [5, 2, 4], // bone weights (bytes)
  [6, 1, 12], // tangent
];

export function writeGeom(g: GeomData): Uint8Array {
  const n = g.positions.length / 3;
  if (n > 0xffff) throw new Error('Too many lash vertices for one mesh');
  const w = new Writer();
  // RCOL header: version 3, 0 public, 0 unused, 0 external, 1 internal key, then chunk pos/size.
  for (const v of [3, 0, 0, 0, 1]) w.i32(v);
  w.id64(g.self.instance);
  w.u32(g.self.type);
  w.u32(g.self.group);
  const chunkPosAt = w.pos;
  w.u32(0);
  w.u32(0);
  const chunkPos = w.pos;
  w.patchU32(chunkPosAt, chunkPos);

  for (const c of 'GEOM') w.u8(c.charCodeAt(0));
  w.i32(14);
  const tgiOffAt = w.pos;
  w.i32(0);
  w.i32(4 + g.textures.length * 16);
  w.u32(g.shader);
  const mtnfSizeAt = w.pos;
  w.i32(0);
  const mtnfStart = w.pos;
  writeMtnf(w, g.params);
  w.patchU32(mtnfSizeAt, w.pos - mtnfStart);
  w.i32(0); // merge group
  w.i32(0); // sort order
  w.i32(n);
  w.i32(FORMATS.length);
  for (const [type, sub, size] of FORMATS) {
    w.i32(type);
    w.i32(sub);
    w.u8(size);
  }
  for (let v = 0; v < n; v++) {
    for (let k = 0; k < 3; k++) w.f32(g.positions[v * 3 + k]);
    for (let k = 0; k < 3; k++) w.f32(g.normals[v * 3 + k]);
    w.f32(g.uv0[v * 2]);
    w.f32(g.uv0[v * 2 + 1]);
    w.f32(g.uv1[v * 2]);
    w.f32(g.uv1[v * 2 + 1]);
    w.u32(g.tags[v]);
    for (let k = 0; k < 4; k++) w.u8(g.boneIdx[v * 4 + k]);
    for (let k = 0; k < 4; k++) w.u8(g.boneWeight[v * 4 + k]);
    for (let k = 0; k < 3; k++) w.f32(g.tangents[v * 3 + k]);
  }
  w.i32(1); // one sub-mesh
  w.u8(2); // u16 indices
  w.i32(g.indices.length);
  for (const i of g.indices) w.u16(i);
  w.i32(g.stitchUv1 ? n : 0); // UV stitches: vertex, count, then that many UVs
  if (g.stitchUv1)
    for (let v = 0; v < n; v++) {
      w.i32(v);
      w.i32(2);
      for (let k = 0; k < 2; k++) {
        w.f32(g.uv1[v * 2]);
        w.f32(g.uv1[v * 2 + 1]);
      }
    }
  w.i32(0); // seam stitches
  w.i32(0); // slot rays
  w.i32(g.bones.length);
  for (const b of g.bones) w.u32(b);
  // The texture-key list; its offset counts from just after the offset field.
  w.patchU32(tgiOffAt, w.pos - (tgiOffAt + 4));
  w.i32(g.textures.length);
  for (const t of g.textures) {
    w.u32(t.type);
    w.u32(t.group);
    w.id64(t.instance);
  }
  w.patchU32(chunkPosAt + 4, w.pos - chunkPos);
  return w.result();
}
