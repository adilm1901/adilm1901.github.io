/**
 * CAS Part (CASP, type 0x034AEECB): the resource that makes an item appear in
 * Create-a-Sim. Complete reader + writer, every field kept, so that
 * write(read(x)) gives back x byte for byte. That round trip is how the writer
 * is tested: tools/caspRoundTrip.ts runs it over every CAS part in the game.
 *
 * Field layout follows the documented CASP format (versions 0x1B–0x34);
 * fields are only present from the version noted beside them.
 */
import { Reader, type Key } from '../ripper/bytes';
import { Writer } from './writer';

export const CASP_TYPE = 0x034aeecb;

export interface CaspLod {
  lod: number;
  unused: number;
  /** sorting, specLevel, castShadow per asset. */
  assets: [number, number, number][];
  indexes: number[];
}

export interface Slider3 {
  min: number;
  max: number;
  step: number;
}

export interface CaspFull {
  version: number;
  presetCount: number;
  name: string;
  sortPriority: number;
  swatchOrder: number;
  outfitId: number;
  materialHash: number;
  paramFlags: number;
  paramFlags2: number; // v39+
  layerId: number; // v50+
  excludePartFlags: string[]; // u64 each (1 before v41, 2 from v41, a list from v51)
  excludeModifierRegionFlags: string; // u64 (u32 before v37)
  tags: { category: number; value: number }[];
  price: number;
  titleKey: number;
  descKey: number;
  createDescKey: number; // v43+
  textureSpace: number;
  bodyType: number;
  bodySubType: number;
  ageGender: number;
  species: number; // v32+
  packId: number; // v34+
  packFlags: number; // v34+
  reserved9: Uint8Array; // v34+ (9 bytes)
  unused2: number; // before v34
  unused3: number; // before v34
  colours: number[]; // swatch colours, ARGB
  buffResKey: number;
  swatchIndex: number;
  voiceEffect: string; // v28+
  materials: [number, number, number] | null; // v30+
  occultBits: number; // v31+
  unknown1: string; // v46+
  oppositeGenderPart: string; // v38+
  fallbackPart: string; // v39+
  opacity: { min: number; step: number }; // v44+
  hue: Slider3; // v44+
  saturation: Slider3; // v44+
  brightness: Slider3; // v44+
  unknown2: Uint8Array; // v46+
  nakedKey: number;
  parentKey: number;
  sortLayer: number;
  lods: CaspLod[];
  slotKeys: Uint8Array;
  textureIndex: number;
  shadowIndex: number;
  compositionMethod: number;
  regionMapIndex: number;
  overrides: { region: number; layer: number }[];
  normalMapIndex: number;
  specularIndex: number;
  uvOverride: number; // v27+
  emissionIndex: number; // v29+
  reserved: number; // v42+
  reserved2: number; // v49+
  reserved3: number; // v52+
  /** Resource table; the *Index fields above point into it. */
  links: Key[];
}

const u64 = (r: Reader) => r.id64();

export function readCasp(data: Uint8Array): CaspFull {
  const r = new Reader(data);
  const version = r.u32();
  const tgiOffset = r.u32();
  const c = { version } as CaspFull;
  c.presetCount = r.u32();
  c.name = r.dotnetString('utf-16be');
  c.sortPriority = r.f32();
  c.swatchOrder = r.u16();
  c.outfitId = r.u32();
  c.materialHash = r.u32();
  c.paramFlags = r.u8();
  c.paramFlags2 = version >= 39 ? r.u8() : 0;
  c.layerId = version >= 50 ? r.u16() : 0;
  c.excludePartFlags = [];
  if (version >= 51) for (let n = r.i32(), i = 0; i < n; i++) c.excludePartFlags.push(u64(r));
  else {
    c.excludePartFlags.push(u64(r));
    if (version >= 41) c.excludePartFlags.push(u64(r));
  }
  c.excludeModifierRegionFlags = version > 36 ? u64(r) : r.u32().toString(16).padStart(16, '0');
  c.tags = [];
  for (let n = r.i32(), i = 0; i < n; i++) c.tags.push({ category: r.u16(), value: version >= 37 ? r.u32() : r.u16() });
  c.price = r.u32();
  c.titleKey = r.u32();
  c.descKey = r.u32();
  c.createDescKey = version >= 0x2b ? r.u32() : 0;
  c.textureSpace = r.u8();
  c.bodyType = r.u32();
  c.bodySubType = r.u32();
  c.ageGender = r.u32();
  c.species = version >= 32 ? r.u32() : 0;
  c.unused2 = c.unused3 = 0;
  c.reserved9 = new Uint8Array(9);
  c.packId = c.packFlags = 0;
  if (version >= 34) {
    c.packId = r.u16();
    c.packFlags = r.u8();
    c.reserved9 = r.bytes(9).slice();
  } else {
    c.unused2 = r.u8();
    if (c.unused2 > 0) c.unused3 = r.u8();
  }
  c.colours = [];
  for (let n = r.u8(), i = 0; i < n; i++) c.colours.push(r.u32());
  c.buffResKey = r.u8();
  c.swatchIndex = r.u8();
  c.voiceEffect = version >= 28 ? u64(r) : '0'.repeat(16);
  c.materials = null;
  if (version >= 30 && r.u8() > 0) c.materials = [r.u32(), r.u32(), r.u32()];
  c.occultBits = version >= 31 ? r.u32() : 0;
  const zero = '0'.repeat(16);
  c.unknown1 = version >= 0x2e ? u64(r) : zero;
  c.oppositeGenderPart = version >= 38 ? u64(r) : zero;
  c.fallbackPart = version >= 39 ? u64(r) : zero;
  const s3 = (): Slider3 => ({ min: r.f32(), max: r.f32(), step: r.f32() });
  if (version >= 44) {
    c.opacity = { min: r.f32(), step: r.f32() };
    c.hue = s3();
    c.saturation = s3();
    c.brightness = s3();
  } else {
    c.opacity = { min: 0.2, step: 0.05 };
    c.hue = c.saturation = c.brightness = { min: -0.5, max: 0.5, step: 0.05 };
  }
  c.unknown2 = version >= 0x2e ? r.bytes(r.u8()).slice() : new Uint8Array(0);
  c.nakedKey = r.u8();
  c.parentKey = r.u8();
  c.sortLayer = r.i32();
  c.lods = [];
  for (let n = r.u8(), i = 0; i < n; i++) {
    const lod = r.u8();
    const unused = r.u32();
    const assets: CaspLod['assets'] = [];
    for (let m = r.u8(), j = 0; j < m; j++) assets.push([r.i32(), r.i32(), r.i32()]);
    const indexes: number[] = [];
    for (let m = r.u8(), j = 0; j < m; j++) indexes.push(r.u8());
    c.lods.push({ lod, unused, assets, indexes });
  }
  c.slotKeys = r.bytes(r.u8()).slice();
  c.textureIndex = r.u8();
  c.shadowIndex = r.u8();
  c.compositionMethod = r.u8();
  c.regionMapIndex = r.u8();
  c.overrides = [];
  for (let n = r.u8(), i = 0; i < n; i++) c.overrides.push({ region: r.u8(), layer: r.f32() });
  c.normalMapIndex = r.u8();
  c.specularIndex = r.u8();
  c.uvOverride = version >= 27 ? r.u32() : 0;
  c.emissionIndex = version >= 29 ? r.u8() : 0;
  c.reserved = version >= 42 ? r.u8() : 0;
  c.reserved2 = version >= 49 ? r.u8() : 0;
  c.reserved3 = version >= 52 ? r.u8() : 0;
  if (r.pos !== tgiOffset + 8) throw new Error(`CASP v${version}: fields end at ${r.pos}, table at ${tgiOffset + 8}`);
  c.links = [];
  for (let n = r.u8(), i = 0; i < n; i++) c.links.push(r.keyIGT());
  return c;
}

export function writeCasp(c: CaspFull): Uint8Array {
  const w = new Writer();
  const v = c.version;
  w.u32(v);
  const offsetAt = w.pos;
  w.u32(0); // resource table offset, patched below
  w.u32(c.presetCount);
  w.dotnetString(c.name, 'utf-16be');
  w.f32(c.sortPriority);
  w.u16(c.swatchOrder);
  w.u32(c.outfitId);
  w.u32(c.materialHash);
  w.u8(c.paramFlags);
  if (v >= 39) w.u8(c.paramFlags2);
  if (v >= 50) w.u16(c.layerId);
  if (v >= 51) {
    w.i32(c.excludePartFlags.length);
    for (const f of c.excludePartFlags) w.id64(f);
  } else {
    w.id64(c.excludePartFlags[0] ?? '0');
    if (v >= 41) w.id64(c.excludePartFlags[1] ?? '0');
  }
  if (v > 36) w.id64(c.excludeModifierRegionFlags);
  else w.u32(parseInt(c.excludeModifierRegionFlags.slice(8), 16));
  w.i32(c.tags.length);
  for (const t of c.tags) {
    w.u16(t.category);
    if (v >= 37) w.u32(t.value);
    else w.u16(t.value);
  }
  w.u32(c.price);
  w.u32(c.titleKey);
  w.u32(c.descKey);
  if (v >= 0x2b) w.u32(c.createDescKey);
  w.u8(c.textureSpace);
  w.u32(c.bodyType);
  w.u32(c.bodySubType);
  w.u32(c.ageGender);
  if (v >= 32) w.u32(c.species);
  if (v >= 34) {
    w.u16(c.packId);
    w.u8(c.packFlags);
    w.bytes(c.reserved9);
  } else {
    w.u8(c.unused2);
    if (c.unused2 > 0) w.u8(c.unused3);
  }
  w.u8(c.colours.length);
  for (const col of c.colours) w.u32(col);
  w.u8(c.buffResKey);
  w.u8(c.swatchIndex);
  if (v >= 28) w.id64(c.voiceEffect);
  if (v >= 30) {
    w.u8(c.materials ? 3 : 0);
    if (c.materials) for (const m of c.materials) w.u32(m);
  }
  if (v >= 31) w.u32(c.occultBits);
  if (v >= 0x2e) w.id64(c.unknown1);
  if (v >= 38) w.id64(c.oppositeGenderPart);
  if (v >= 39) w.id64(c.fallbackPart);
  if (v >= 44) {
    w.f32(c.opacity.min);
    w.f32(c.opacity.step);
    for (const s of [c.hue, c.saturation, c.brightness]) {
      w.f32(s.min);
      w.f32(s.max);
      w.f32(s.step);
    }
  }
  if (v >= 0x2e) {
    w.u8(c.unknown2.length);
    w.bytes(c.unknown2);
  }
  w.u8(c.nakedKey);
  w.u8(c.parentKey);
  w.i32(c.sortLayer);
  w.u8(c.lods.length);
  for (const l of c.lods) {
    w.u8(l.lod);
    w.u32(l.unused);
    w.u8(l.assets.length);
    for (const a of l.assets) for (const x of a) w.i32(x);
    w.u8(l.indexes.length);
    for (const i of l.indexes) w.u8(i);
  }
  w.u8(c.slotKeys.length);
  w.bytes(c.slotKeys);
  w.u8(c.textureIndex);
  w.u8(c.shadowIndex);
  w.u8(c.compositionMethod);
  w.u8(c.regionMapIndex);
  w.u8(c.overrides.length);
  for (const o of c.overrides) {
    w.u8(o.region);
    w.f32(o.layer);
  }
  w.u8(c.normalMapIndex);
  w.u8(c.specularIndex);
  if (v >= 27) w.u32(c.uvOverride);
  if (v >= 29) w.u8(c.emissionIndex);
  if (v >= 42) w.u8(c.reserved);
  if (v >= 49) w.u8(c.reserved2);
  if (v >= 52) w.u8(c.reserved3);
  w.patchU32(offsetAt, w.pos - 8);
  w.u8(c.links.length);
  for (const k of c.links) {
    w.id64(k.instance);
    w.u32(k.group);
    w.u32(k.type);
  }
  return w.result();
}
