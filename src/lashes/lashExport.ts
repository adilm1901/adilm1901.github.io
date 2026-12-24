/**
 * Lashes → a Sims 4 eye accessory (body type 11, "Glasses", where CC lashes go).
 *
 * Resources, mirroring how CC lashes and EA glasses are built:
 *   - GEOM: the lash mesh on the unmorphed head, SimGlass shader. Every vertex
 *     has the eyelid bones (so lashes blink), displacement-map UV and vertex
 *     tag (so face shapes carry them along) of the lid point it grows from.
 *   - RLE2 texture: the full 2048×4096 CAS texture, transparent except the
 *     glasses region, where the lashes are painted.
 *   - Region map: "eyes" region, this mesh.
 *   - CASP: glasses slot, sort layer 17100 (as CC lashes), LOD 0 only.
 * The material's own texture slots point at EA textures by ID (nothing of
 * EA's is copied); in CAS the part's texture replaces the diffuse anyway.
 *
 * The app exports sheets (lashSheet.ts). The older one-ribbon-per-lash format
 * (ribbonExport.ts) uses the same packaging and is kept for later work.
 */
import { fnv32, fnv64 } from '../ripper/bytes';
import type { LashLine, SkinPoint } from '../ripper/lashLine';
import type { Img } from '../ripper/textures';
import { CASP_TYPE, writeCasp, type CaspFull } from '../pack/casp';
import type { Resource } from '../pack/dbpf';
import { GEOM_TYPE, SIM_GLASS, simGlassParams, writeGeom } from '../pack/geom';
import { colourTag, THUMB_TYPE } from '../pack/makeup';
import { encodeRLE2, RLE2_TYPE } from '../pack/rle2';
import type { Lash, LashRow } from './lashGeometry';
import { buildSheets, sheetMesh } from './lashSheet';

const CC_GROUP = 0x80000000;
const REGION_MAP_TYPE = 0xac16fbec;
const DST_TYPE = 0x00b2d882;
/** EA SimGlass glasses' diffuse/alpha and specular textures (yuAcc_GlassesWrap). */
const EA_DIFFUSE = 'e09b88ab57e65082';
const EA_SPECULAR = '580f8249e2b740e1';
const LASH_SORT_LAYER = 17100;
const FLAGS = 0x28; // show in CAS; never randomly on townies
const TEEN_TO_ELDER = 0x78;
const GENDER = { female: 0x2000, male: 0x1000 };

/**
 * CAS filter tags [category, value], as on installed CC lashes. WHY they matter:
 * CAS only lists a part that has tags for the outfit being edited. Every one of
 * the 1,235 glasses the game lists has them (tools/lashVisibility.ts); without
 * them the package loads but the item never shows up.
 */
const CAS_TAGS = [
  ...[80, 2054, 77, 78, 2053, 83, 335, 81].map((v) => [70, v]), // outfit types: everyday, formal, …
  ...[84, 291, 71].map((v) => [68, v]),
  ...[1530, 1529].map((v) => [111, v]),
  ...[1310, 2208, 1677, 2279].map((v) => [109, v]),
  [96, 584],
  ...[238, 241, 244, 10265, 986, 65598].map((v) => [66, v]),
].map(([category, value]) => ({ category, value }));

/**
 * Vertex tag for lashes in the glasses slot, by byte from the top:
 *   0b  the body slot the mesh belongs to (3 head, 2 hair, 1 hat, 11 glasses)
 *   00  how much of the nearest head point's movement the vertex takes, 0-3f:
 *       filled in per vertex, strongest at the root (see lashFollow.ts)
 *   7f  displacement maps move it fully
 * WHY it matters: heads take their shape from blend shapes keyed by vertex id,
 * which lashes don't have. Left at 00 without anything in its place, the lid
 * moves and the lashes stay 2-5 mm too high and too far back, so the lid hides
 * their roots (tools/lashFit.ts, lashBuried.ts, lashCompare.ts).
 */
export const LASH_TAG = 0x0b007f00;

function newId(seed: string): string {
  const h = fnv64(`${seed}:${Date.now()}:${Math.random()}`);
  return (parseInt(h[0], 16) | 8).toString(16) + h.slice(1);
}

/** Region map: one entry, region 0 (eyes), pointing at the mesh. */
function regionMap(self: string, geom: { type: number; group: number; instance: string }): Uint8Array {
  const b = new Uint8Array(81);
  const v = new DataView(b.buffer);
  let o = 0;
  const u32 = (x: number) => (v.setUint32(o, x >>> 0, true), (o += 4));
  const id = (hex: string) => (u32(parseInt(hex.slice(8), 16)), u32(parseInt(hex.slice(0, 8), 16)));
  [3, 1, 0, 0, 1].forEach(u32); // context version, 1 public key, 0 external, 0 delayed, 1 object
  id(self);
  u32(REGION_MAP_TYPE);
  u32(CC_GROUP);
  u32(44); // the object starts after this header…
  u32(37); // …and is 37 bytes
  u32(1); // version
  u32(1); // entries
  u32(0); // region: eyes
  u32(0); // layer (f32 0)
  b[o++] = 0; // not a replacement
  u32(1); // one mesh
  id(geom.instance);
  u32(geom.type);
  u32(geom.group);
  return b;
}

export interface LashExport {
  name: string;
  creator: string;
  line: LashLine;
  lashes: Lash[];
  rows: LashRow[];
  /** JPEG+alpha swatch thumbnail. */
  thumbnail?: Uint8Array;
}

/** A lash mesh ready for the game, whichever way it was modelled. */
export interface GameMesh {
  positions: number[];
  normals: number[];
  tangents: number[];
  /** Where each vertex samples the CAS texture. */
  uv0: number[];
  /** Skin each vertex takes its bones and displacement-map UV from. */
  source: SkinPoint[];
  /** How much of the nearest head point's movement each vertex takes, 0-3f. */
  follow: ArrayLike<number>;
  indices: number[];
}

/** The app's lashes: painted sheets. */
export function lashResources(x: LashExport): Resource[] {
  const built = buildSheets(x.line, x.lashes, x.rows);
  if (!built.sheets.length) throw new Error('No lashes to export');
  return packLashes(x, sheetMesh(built), sheetTexture(built.image), mainColour(x.lashes));
}

/** The CAS texture: 2048×4096 (as detailed CC lashes use), with the painted region in the glasses area. */
function sheetTexture(region: Img): Img {
  const [w, h] = [region.width * 4, region.height * 16];
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < region.height; y++) rgba.set(region.rgba.subarray(y * region.width * 4, (y + 1) * region.width * 4), ((h / 16 + y) * w + w / 2) * 4);
  return { width: w, height: h, rgba };
}

/** The colour most lashes use, for the CAS swatch. */
export function mainColour(lashes: Lash[]): string {
  const n = new Map<string, number>();
  for (const l of lashes) n.set(l.color, (n.get(l.color) ?? 0) + 1);
  return [...n].sort((a, b) => b[1] - a[1])[0][0];
}

/** Wraps a mesh and its texture as one CAS item. */
export function packLashes(x: Omit<LashExport, 'lashes' | 'rows'>, m: GameMesh, texture: Img, main: string): Resource[] {
  const partId = newId(`${x.creator}:lashes:${x.name}`);
  const geomKey = { type: GEOM_TYPE, group: CC_GROUP, instance: newId(`${partId}:geom`) };
  const textureId = newId(`${partId}:texture`);
  const regionId = geomKey.instance;

  // Per-vertex game data from the skin each strand grows from.
  const n = m.positions.length / 3;
  const bones: number[] = [];
  const boneIdx = new Uint8Array(n * 4), boneWeight = new Uint8Array(n * 4);
  const uv1 = new Float32Array(n * 2), tags = new Uint32Array(n);
  for (let v = 0; v < n; v++) {
    const src = m.source[v];
    const ws = src.bones.slice(0, 4);
    const total = ws.reduce((s, [, w]) => s + w, 0) || 1;
    let left = 255;
    ws.forEach(([hash, w], k) => {
      let bi = bones.indexOf(hash);
      if (bi < 0) bi = bones.push(hash) - 1;
      const q = k === ws.length - 1 ? left : Math.round((w / total) * 255);
      left -= q;
      boneIdx[v * 4 + k] = bi;
      boneWeight[v * 4 + k] = q;
    });
    if (!ws.length) {
      // No lid data: follow the head.
      let bi = bones.indexOf(fnv32('b__Head__') >>> 0);
      if (bi < 0) bi = bones.push(fnv32('b__Head__') >>> 0) - 1;
      boneIdx[v * 4] = bi;
      boneWeight[v * 4] = 255;
    }
    uv1[v * 2] = src.uv1[0];
    uv1[v * 2 + 1] = src.uv1[1];
    tags[v] = LASH_TAG | (m.follow[v] << 16);
  }

  const geom = writeGeom({
    self: geomKey,
    shader: SIM_GLASS,
    params: simGlassParams(),
    textures: [
      { type: DST_TYPE, group: 0, instance: EA_DIFFUSE },
      { type: DST_TYPE, group: 0, instance: EA_SPECULAR },
    ],
    positions: m.positions,
    normals: m.normals,
    uv0: m.uv0,
    uv1,
    tags,
    boneIdx,
    boneWeight,
    tangents: m.tangents,
    indices: m.indices,
    bones,
    stitchUv1: true,
  });

  const colour = (0xff000000 | parseInt(main.slice(1), 16)) >>> 0;
  const tint = colourTag(colour);
  const safe = (s: string) => s.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'Lashes';
  const casp: CaspFull = {
    version: 46,
    presetCount: 0,
    name: `${safe(x.creator)}_${x.line.gender === 'male' ? 'ym' : 'yf'}Acc_Lashes_${safe(x.name)}`,
    sortPriority: 5,
    swatchOrder: 1,
    outfitId: parseInt(textureId.slice(8), 16) >>> 0,
    materialHash: 0x811c9dc5,
    paramFlags: FLAGS,
    paramFlags2: 0,
    layerId: 0,
    excludePartFlags: ['0'.repeat(16), '0'.repeat(16)],
    excludeModifierRegionFlags: '0'.repeat(16),
    tags: [...(tint !== undefined ? [{ category: 65, value: tint }] : []), ...CAS_TAGS],
    price: 0,
    titleKey: 0,
    descKey: 0,
    createDescKey: 0,
    textureSpace: 0,
    bodyType: 11,
    bodySubType: 0,
    ageGender: TEEN_TO_ELDER | GENDER[x.line.gender ?? 'female'],
    species: 1,
    packId: 0,
    packFlags: 0,
    reserved9: new Uint8Array(9),
    unused2: 0,
    unused3: 0,
    colours: [colour],
    buffResKey: 0,
    swatchIndex: 0,
    voiceEffect: '0'.repeat(16),
    materials: [0, 0, 0],
    occultBits: 0,
    unknown1: '0'.repeat(16),
    oppositeGenderPart: '0'.repeat(16),
    fallbackPart: '0'.repeat(16),
    opacity: { min: 0.2, step: 0.05 },
    hue: { min: -0.5, max: 0.5, step: 0.05 },
    saturation: { min: -0.5, max: 0.5, step: 0.05 },
    brightness: { min: -0.5, max: 0.5, step: 0.05 },
    unknown2: new Uint8Array(0),
    nakedKey: 0,
    parentKey: 0,
    sortLayer: LASH_SORT_LAYER,
    lods: [{ lod: 0, unused: 16, assets: [[0, 8192, 0x8000]], indexes: [1] }],
    slotKeys: new Uint8Array(2),
    textureIndex: 2,
    shadowIndex: 0,
    compositionMethod: 0,
    regionMapIndex: 3,
    overrides: [],
    normalMapIndex: 0,
    specularIndex: 0,
    uvOverride: 11, // the glasses slot, as CC lashes
    emissionIndex: 0,
    reserved: 0,
    reserved2: 0,
    reserved3: 0,
    links: [
      { type: 0, group: 0, instance: '0'.repeat(16) },
      geomKey,
      { type: RLE2_TYPE, group: CC_GROUP, instance: textureId },
      { type: REGION_MAP_TYPE, group: CC_GROUP, instance: regionId },
    ],
  };

  const out: Resource[] = [
    { type: CASP_TYPE, group: CC_GROUP, instance: partId, data: writeCasp(casp) },
    { ...geomKey, data: geom },
    { type: RLE2_TYPE, group: CC_GROUP, instance: textureId, data: encodeRLE2(texture) },
    { type: REGION_MAP_TYPE, group: CC_GROUP, instance: regionId, data: regionMap(regionId, geomKey) },
  ];
  if (x.thumbnail) for (const group of [0x2, 0x102]) out.push({ type: THUMB_TYPE, group, instance: partId, data: x.thumbnail });
  return out;
}
