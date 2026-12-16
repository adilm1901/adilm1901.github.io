/**
 * Parsers for the Sims 4 CAS resources a head rip needs. Each mirrors EA's
 * binary layout field by field; versions gate the fields EA added over time.
 *
 *   CASP   a CAS part (the head, a lipstick...): body type, mesh + texture links
 *   GEOM   a mesh: vertices (position/normal/UV/bones/vertex ids), triangles
 *   SMOD   a face slider: links to a blend shape (BGEO) and/or bone pose (BOND)
 *   Sculpt a face preset ("sculpt"): same idea, plus an optional texture
 *   BGEO   blend shape: per-vertex position/normal deltas, keyed by vertex id
 *   BOND   bone pose: offset/scale/rotation per bone
 *   RIG    the skeleton the bone poses act on
 *   TONE   a skintone: skin textures, colour overlay, swatch colours
 */
import { Reader, type Key } from './bytes';

// ---- CASP ------------------------------------------------------------------------------
export interface Casp {
  version: number;
  name: string;
  bodyType: number;
  ageGender: number;
  compositionMethod: number;
  sortLayer: number;
  /** Mesh links per LOD (indexes into `links`). */
  lods: { lod: number; indexes: number[] }[];
  textureIndex: number;
  links: Key[];
}

export function parseCasp(data: Uint8Array): Casp {
  const r = new Reader(data);
  const version = r.u32();
  const tgiOffset = r.u32();
  r.u32(); // preset count
  const name = r.dotnetString('utf-16be');
  r.f32(); // sort priority
  r.u16(); // swatch order
  r.u32(); // outfit id
  r.u32(); // material hash
  r.u8(); // parameter flags
  if (version >= 39) r.u8();
  if (version >= 50) r.u16(); // layer id
  if (version >= 51) r.skip(r.i32() * 8);
  else {
    r.skip(8);
    if (version >= 41) r.skip(8);
  }
  r.skip(version > 36 ? 8 : 4); // exclude modifier region flags
  const tagCount = r.i32();
  r.skip(tagCount * (version >= 37 ? 6 : 4));
  r.skip(12); // price, title key, desc key
  if (version >= 0x2b) r.u32();
  r.u8(); // texture space
  const bodyType = r.u32();
  r.u32(); // body subtype
  const ageGender = r.u32();
  if (version >= 32) r.u32(); // species
  if (version >= 34) r.skip(2 + 1 + 9);
  else if (r.u8() > 0) r.u8();
  r.skip(r.u8() * 4); // swatch colours
  r.u8(); // buff res key
  r.u8(); // swatch index
  if (version >= 28) r.skip(8); // voice effect
  if (version >= 30 && r.u8() > 0) r.skip(12);
  if (version >= 31) r.u32(); // occult bits
  if (version >= 0x2e) r.skip(8);
  if (version >= 38) r.skip(8); // opposite gender part
  if (version >= 39) r.skip(8); // fallback part
  if (version >= 44) r.skip(8 + 12 * 3); // opacity + hue/sat/brightness sliders
  if (version >= 0x2e) r.skip(r.u8());
  r.u8(); // naked key
  r.u8(); // parent key
  const sortLayer = r.i32();
  const lods: Casp['lods'] = [];
  const lodCount = r.u8();
  for (let i = 0; i < lodCount; i++) {
    const lod = r.u8();
    r.u32();
    r.skip(r.u8() * 12); // LOD assets
    const n = r.u8();
    const indexes: number[] = [];
    for (let j = 0; j < n; j++) indexes.push(r.u8());
    lods.push({ lod, indexes });
  }
  r.skip(r.u8()); // slot keys
  const textureIndex = r.u8();
  r.u8(); // shadow index
  const compositionMethod = r.u8();
  r.u8(); // region map index
  r.skip(r.u8() * 5); // overrides
  // The resource table sits at a known offset (counted from byte 8), which is
  // more robust than parsing the remaining version-dependent bytes.
  r.pos = tgiOffset + 8;
  const links: Key[] = [];
  const n = r.u8();
  for (let i = 0; i < n; i++) links.push(r.keyIGT());
  return { version, name, bodyType, ageGender, compositionMethod, sortLayer, lods, textureIndex, links };
}

export function caspMeshes(c: Casp, lod = 0): Key[] {
  return c.lods.filter((l) => l.lod === lod).flatMap((l) => l.indexes.map((i) => c.links[i]));
}

// ---- GEOM ------------------------------------------------------------------------------
export interface Geom {
  version: number;
  shader: number;
  positions: Float32Array;
  normals: Float32Array;
  /** First UV set (the texture layout). */
  uvs: Float32Array;
  indices: Uint32Array;
  /** Per vertex: 4 bone indexes into `boneHashes` + 4 weights (0..1). */
  boneIdx?: Uint8Array;
  boneWeight?: Float32Array;
  boneHashes: number[];
  /** Morph vertex ids (BGEO deltas are keyed by these). */
  vertexIds?: Int32Array;
  /**
   * Second UV set: where each vertex sits on displacement maps (DMaps). The
   * left half of the face has negative U, meaning "mirror the right side".
   */
  uv1?: Float32Array;
  /** Per-vertex tag (bits 8–15: how much DMaps may move it; bits 0–5: robe blend). */
  tags?: Uint32Array;
  /** Seam vertices: the DMap UV to use instead of uv1 (keeps both sides of a seam together). */
  stitchUv1: Map<number, [number, number]>;
}

export function parseGeom(data: Uint8Array): Geom {
  const r = new Reader(data);
  // RCOL wrapper: counts, key table, then one chunk = the GEOM itself.
  r.i32();
  r.i32();
  r.i32();
  const extCount = r.i32();
  const intCount = r.i32();
  r.skip((intCount + extCount) * 16);
  const chunkPos = r.u32();
  r.pos = chunkPos;
  if (r.ascii(4) !== 'GEOM') throw new Error('Not a GEOM mesh');
  const version = r.i32();
  r.i32(); // TGI offset
  r.i32(); // TGI size
  const shader = r.u32();
  if (shader !== 0) r.skip(r.i32()); // material (MTNF) block
  r.i32(); // merge group
  r.i32(); // sort order
  const numVerts = r.i32();
  const fcount = r.i32();
  const formats: { type: number; sub: number; size: number }[] = [];
  for (let i = 0; i < fcount; i++) formats.push({ type: r.i32(), sub: r.i32(), size: r.u8() });

  const positions = new Float32Array(numVerts * 3);
  const normals = new Float32Array(numVerts * 3);
  const uvs = new Float32Array(numVerts * 2);
  const has = (t: number) => formats.some((f) => f.type === t);
  const boneIdx = has(4) ? new Uint8Array(numVerts * 4) : undefined;
  const boneWeight = has(5) ? new Float32Array(numVerts * 4) : undefined;
  const vertexIds = has(10) ? new Int32Array(numVerts) : undefined;
  const uvSets = formats.filter((f) => f.type === 3).length;
  const uv1 = uvSets > 1 ? new Float32Array(numVerts * 2) : undefined;
  const tags = has(7) ? new Uint32Array(numVerts) : undefined;

  for (let v = 0; v < numVerts; v++) {
    let uvSet = 0;
    for (const f of formats) {
      const start = r.pos;
      switch (f.type) {
        case 1:
          positions[v * 3] = r.f32();
          positions[v * 3 + 1] = r.f32();
          positions[v * 3 + 2] = r.f32();
          break;
        case 2:
          normals[v * 3] = r.f32();
          normals[v * 3 + 1] = r.f32();
          normals[v * 3 + 2] = r.f32();
          break;
        case 3:
          if (uvSet === 0) {
            uvs[v * 2] = r.f32();
            uvs[v * 2 + 1] = r.f32();
          } else if (uvSet === 1) {
            uv1![v * 2] = r.f32();
            uv1![v * 2 + 1] = r.f32();
          }
          uvSet++;
          break;
        case 7:
          tags![v] = r.u32();
          break;
        case 4:
          for (let k = 0; k < 4; k++) boneIdx![v * 4 + k] = r.u8();
          break;
        case 5:
          for (let k = 0; k < 4; k++) boneWeight![v * 4 + k] = f.sub === 1 ? r.f32() : r.u8() / 255;
          break;
        case 10:
          vertexIds![v] = r.i32();
          break;
      }
      r.pos = start + f.size; // every element type declares its own size
    }
  }

  r.i32(); // sub-mesh count
  const bpf = r.u8();
  const numIdx = r.i32();
  const indices = new Uint32Array(numIdx);
  for (let i = 0; i < numIdx; i++) indices[i] = bpf === 1 ? r.u8() : bpf === 2 ? r.u16() : r.u32();

  const stitchUv1 = new Map<number, [number, number]>();
  if (version === 5) r.i32();
  else if (version >= 12) {
    const uvStitches = r.i32();
    for (let i = 0; i < uvStitches; i++) {
      const index = r.i32();
      const count = r.i32();
      const first: [number, number] = count > 0 ? [r.f32(), r.f32()] : [0, 0];
      r.skip(Math.max(0, count - 1) * 8);
      if (count > 0) stitchUv1.set(index, first);
    }
    if (version >= 13) r.skip(r.i32() * 6); // seam stitches
    const slots = r.i32();
    r.skip(slots * (4 + 6 + 8 + 4 + 12 + 12 + 16 + (version >= 14 ? 4 : 1)));
  }
  const boneHashes: number[] = [];
  const boneCount = r.i32();
  for (let i = 0; i < boneCount; i++) boneHashes.push(r.u32());
  return { version, shader, positions, normals, uvs, indices, boneIdx, boneWeight, boneHashes, vertexIds, uv1, tags, stitchUv1 };
}

// ---- SMOD / Sculpt / BOND / BGEO share a key-list header ------------------------------
interface KeyHeader {
  publicKeys: Key[];
  delayKeys: Key[];
}

function keyHeader(r: Reader, bond = false): KeyHeader {
  r.u32(); // context version
  const pub = r.u32();
  const ext = r.u32();
  const delay = r.u32();
  const obj = r.u32();
  const publicKeys: Key[] = [];
  for (let i = 0; i < pub; i++) publicKeys.push(r.keyITG());
  if (bond && obj > pub) r.skip((obj - pub) * 16); // private keys
  r.skip(ext * 16);
  const delayKeys: Key[] = [];
  for (let i = 0; i < delay; i++) delayKeys.push(r.keyITG());
  r.skip(obj * 8); // object positions
  return { publicKeys, delayKeys };
}

export interface Smod {
  region: number;
  bgeo?: Key;
  bond?: Key;
  dmapShape?: Key;
}

const nonZero = (k: Key): Key | undefined => (/^0+$/.test(k.instance) ? undefined : k);

export function parseSmod(data: Uint8Array): Smod {
  const r = new Reader(data);
  const h = keyHeader(r);
  const version = r.u32();
  r.u32(); // age/gender
  const region = r.u32();
  if (version >= 144) r.u32();
  r.u32(); // link tag
  const bond = nonZero(r.keyITG());
  const dmapShape = nonZero(r.keyITG());
  return { region, bgeo: h.delayKeys[0] && nonZero(h.delayKeys[0]), bond, dmapShape };
}

export interface Sculpt {
  region: number;
  bgeo?: Key;
  bond?: Key;
  dmapShape?: Key;
  texture?: Key;
}

export function parseSculpt(data: Uint8Array): Sculpt {
  const r = new Reader(data);
  const h = keyHeader(r);
  const version = r.u32();
  r.u32();
  const region = r.u32();
  if (version > 0x60) r.u32();
  r.u32(); // link tag
  const texture = nonZero(r.keyITG());
  if (version > 0x60) r.skip(32); // specular + bump refs
  r.u8();
  const dmapShape = nonZero(r.keyITG());
  r.keyITG(); // dmap normals
  const bond = version > 0x60 ? nonZero(r.keyITG()) : undefined;
  return { region, bgeo: h.delayKeys[0] && nonZero(h.delayKeys[0]), bond, dmapShape, texture };
}

export interface BoneAdjust {
  bone: number;
  offset: [number, number, number];
  scale: [number, number, number];
  rotation: [number, number, number, number];
}

export function parseBond(data: Uint8Array): BoneAdjust[] {
  const r = new Reader(data);
  keyHeader(r, true);
  r.u32(); // version
  const n = r.u32();
  const out: BoneAdjust[] = [];
  for (let i = 0; i < n; i++) {
    out.push({
      bone: r.u32(),
      offset: [r.f32(), r.f32(), r.f32()],
      scale: [r.f32(), r.f32(), r.f32()],
      rotation: [r.f32(), r.f32(), r.f32(), r.f32()],
    });
  }
  return out;
}

export interface Bgeo {
  /** LOD 0 only: vertex-id range and, per vertex, where its deltas are. */
  indexBase: number;
  count: number;
  posIndex: Int32Array; // -1 = no position delta
  normIndex: Int32Array; // -1 = no normal delta
  vectors: Float32Array; // xyz per delta vector
}

export function parseBgeo(data: Uint8Array): Bgeo {
  const r = new Reader(data);
  keyHeader(r);
  if (r.ascii(4) !== 'BGEO') throw new Error('Not a BGEO blend shape');
  r.u32(); // version 0x600
  const lodCount = r.u32();
  const totalVerts = r.u32();
  const totalVectors = r.u32();
  const lods: { base: number; verts: number }[] = [];
  for (let i = 0; i < lodCount; i++) {
    const base = r.u32();
    const verts = r.u32();
    r.u32();
    lods.push({ base, verts });
  }
  const count = lods[0]?.verts ?? 0;
  const posIndex = new Int32Array(count).fill(-1);
  const normIndex = new Int32Array(count).fill(-1);
  // Each blend entry stores flags + an offset; the delta's index is the
  // running sum of offsets.
  let running = 0;
  for (let i = 0; i < totalVerts; i++) {
    const v = r.i16();
    const offset = v >> 2;
    const index = running + offset;
    running = index;
    if (i < count) {
      if (v & 1) posIndex[i] = index;
      if (v & 2) normIndex[i] = index + (v & 1 ? 1 : 0);
    }
  }
  const vectors = new Float32Array(totalVectors * 3);
  for (let i = 0; i < totalVectors * 3; i++) {
    const raw = r.u16();
    vectors[i] = (((raw ^ 0x8000) << 16) >> 16) / 8000; // 16-bit fixed point
  }
  return { indexBase: lods[0]?.base ?? 0, count, posIndex, normIndex, vectors };
}

// ---- RIG -------------------------------------------------------------------------------
export interface Bone {
  name: string;
  hash: number;
  parent: number;
  position: [number, number, number];
  rotation: [number, number, number, number];
  scale: [number, number, number];
}

export function parseRig(data: Uint8Array): Bone[] {
  const r = new Reader(data);
  r.i32();
  r.i32();
  const n = r.i32();
  const bones: Bone[] = [];
  for (let i = 0; i < n; i++) {
    const position: [number, number, number] = [r.f32(), r.f32(), r.f32()];
    const rotation: [number, number, number, number] = [r.f32(), r.f32(), r.f32(), r.f32()];
    const scale: [number, number, number] = [r.f32(), r.f32(), r.f32()];
    const name = r.ascii(r.i32());
    r.i32(); // opposing bone
    const parent = r.i32();
    const hash = r.u32();
    r.u32(); // flags
    bones.push({ name, hash, parent, position, rotation, scale });
  }
  return bones;
}

// ---- TONE ------------------------------------------------------------------------------
export interface Tone {
  version: number;
  /** Skin texture per sun state (0 = normal, then tanned/burnt). */
  skinTextures: string[];
  /** Age/gender-specific overlay textures. */
  overlays: { ageGender: number; texture: string }[];
  hue: number;
  saturation: number;
  opacity: number;
  /** Swatch colours shown in CAS (ARGB). */
  colours: number[];
  /** CAS category tags: [category, value] pairs (undertone, panel grouping…). */
  tags: [number, number][];
  /** Position in the CAS swatch list. */
  sortOrder: number;
  /** CAS panel the swatch sits in (v11+). */
  panel: number;
  /** Brightness slider range for this tone (v11+). */
  slider: { low: number; high: number; step: number };
}

export function parseTone(data: Uint8Array): Tone {
  const r = new Reader(data);
  const version = r.u32();
  const skinTextures: string[] = [];
  if (version >= 10) {
    const n = r.u8();
    for (let i = 0; i < n; i++) {
      skinTextures.push(r.id64());
      r.skip(8 + 12); // overlay instance, multipliers
    }
  } else skinTextures.push(r.id64());
  const overlays: Tone['overlays'] = [];
  const on = r.i32();
  for (let i = 0; i < on; i++) overlays.push({ ageGender: r.u32(), texture: r.id64() });
  const saturation = r.u16();
  const hue = r.u16();
  const opacity = r.u32();
  const tags: [number, number][] = [];
  const tn = r.i32();
  for (let i = 0; i < tn; i++) tags.push([r.u16(), version >= 7 ? r.u32() : r.u16()]);
  if (version < 10) r.f32();
  const colours: number[] = [];
  const cn = r.u8();
  for (let i = 0; i < cn; i++) colours.push(r.u32());
  const sortOrder = r.f32();
  if (version < 10) r.f32();
  if (version >= 8) r.id64(); // tuning instance
  let panel = 0;
  // Brightness range; older tones get the game's default of ±0.05 in 0.005 steps.
  const slider = { low: -0.05, high: 0.05, step: 0.005 };
  if (version > 10) {
    panel = r.u16();
    slider.low = r.f32();
    slider.high = r.f32();
    slider.step = r.f32();
  }
  return { version, skinTextures, overlays, hue, saturation, opacity, colours, tags, sortOrder, panel, slider };
}

// ---- DMap (deformer / displacement map) ---------------------------------------------------
/**
 * A displacement map: a small image whose pixels are 3D offsets. Vertices
 * look themselves up by their second UV set (`Geom.uv1`). Rows are stored as
 * scanlines, raw or run-length encoded, only for the rectangle that has data.
 * Each byte maps linearly onto [min, min + delta]; 0x80 means "no change".
 */
export interface DMap {
  width: number;
  height: number;
  minCol: number;
  maxCol: number;
  minRow: number;
  maxRow: number;
  /** True for normal-direction maps (we only apply shape maps). */
  normals: boolean;
  /** Offsets, rows × cols × 3 (skin-tight channel). */
  skin: Float32Array;
  /** Robe channel (for loose clothing), same layout. */
  robe: Float32Array;
}

export function parseDmap(data: Uint8Array): DMap | null {
  const r = new Reader(data);
  const version = r.u32();
  const doubledWidth = r.u32();
  const height = r.u32();
  r.u32(); // age/gender
  if (version > 5) r.u32(); // species
  r.u8(); // physique
  const normals = r.u8() === 1;
  const minCol = r.u32();
  const maxCol = r.u32();
  const minRow = r.u32();
  const maxRow = r.u32();
  const robeChannel = r.u8(); // 0 present, 1 dropped, 2 copy of skin
  let skinMin = normals ? -0.75 : -0.2;
  let skinDelta = normals ? 1.5 : 0.4;
  let robeMin = skinMin;
  let robeDelta = skinDelta;
  if (version > 6) {
    skinMin = r.f32();
    skinDelta = r.f32();
    if (robeChannel === 0) {
      robeMin = r.f32();
      robeDelta = r.f32();
    } else {
      robeMin = skinMin;
      robeDelta = skinDelta;
    }
  }
  const totalBytes = r.i32();
  if (totalBytes === 0 || maxCol === 0) return null;
  const w = maxCol - minCol + 1;
  const h = maxRow - minRow + 1;
  const skinB = new Uint8Array(w * h * 3).fill(0x80);
  const robeB = new Uint8Array(w * h * 3).fill(0x80);
  for (let row = 0; row < h; row++) {
    const size = r.u16();
    const compression = r.u8(); // 0 raw, 1 RLE, 2 no data
    const lineRobe = compression === 2 ? 1 : r.u8();
    const px = lineRobe === 0 ? 6 : 3;
    const put = (col: number, src: Uint8Array, at: number) => {
      const o = (row * w + col) * 3;
      skinB.set(src.subarray(at, at + 3), o);
      if (lineRobe === 0) robeB.set(src.subarray(at + 3, at + 6), o);
      else if (lineRobe === 2) robeB.set(src.subarray(at, at + 3), o);
    };
    if (compression === 0) {
      const raw = r.bytes(w * px);
      for (let c = 0; c < w; c++) put(c, raw, c * px);
    } else if (compression === 1) {
      const n = r.u8();
      const pixelPos: number[] = [];
      const dataPos: number[] = [];
      for (let i = 0; i < n; i++) pixelPos.push(r.u16());
      for (let i = 0; i < n; i++) dataPos.push(r.u16());
      const runs = r.bytes(size - (4 + 1 + 4 * n));
      // Runs of (length, value). The index tables let a reader jump near any column;
      // we decode the whole line in order instead.
      let col = 0;
      for (let at = 0; at + px < runs.length && col < w; at += 1 + px) {
        const len = runs[at];
        if (len === 0) break;
        for (let k = 0; k < len && col < w; k++) put(col++, runs, at + 1);
      }
    }
  }
  const decode = (b: Uint8Array, min: number, delta: number) => {
    const out = new Float32Array(b.length);
    for (let i = 0; i < b.length; i++) out[i] = b[i] === 0x80 ? 0 : (b[i] * delta) / 255 + min;
    return out;
  };
  return { width: doubledWidth / 2, height, minCol, maxCol, minRow, maxRow, normals, skin: decode(skinB, skinMin, skinDelta), robe: decode(robeB, robeMin, robeDelta) };
}
