/**
 * Turns painted layers into Sims 4 CAS items.
 *
 * Each item is three kinds of resource, the same set Sims 4 Studio writes:
 *  - a CAS part (CASP): what CAS lists. Its settings come from the EA part
 *    for the same slot (src/data/caspTemplates.json), with your name, colour,
 *    blend and texture swapped in.
 *  - the texture (LRLE): the layer exactly as painted, full 1024×2048 atlas.
 *  - thumbnails (two JPEGs, the swatch picture in CAS).
 * All items go into one .package; each gets fresh random-looking ids so
 * re-exporting never overwrites an earlier export (or anyone else's CC).
 */
import TEMPLATES from '../data/caspTemplates.json';
import { fnv64 } from '../ripper/bytes';
import type { Img } from '../ripper/textures';
import { CASP_TYPE, writeCasp, type CaspFull } from './casp';
import { writePackage, type Resource } from './dbpf';
import { encodeLRLE, LRLE_TYPE } from './lrle';

export const THUMB_TYPE = 0x3c1af1f2;
/** Sims 4 Studio puts custom content in group 0x80000000. */
const CC_GROUP = 0x80000000;

export type Slot = (typeof TEMPLATES.slots)[number];
export const SLOTS: readonly Slot[] = TEMPLATES.slots;
export const slotsFor = (layerId: string): Slot[] => SLOTS.filter((s) => s.layers.includes(layerId));

/** EA's shine (specular) maps, linked by id from the base game, never copied. */
const SHINE = 0xba856c78;
export interface Finish {
  id: string;
  label: string;
  /** Instance of an EA base-game shine map; null = matte (no link). */
  shine: string | null;
}
/**
 * Shine is a separate map linked from the CAS part, not part of the blend.
 * Ids come from EA's own base-game parts (tools/lipShine.ts lists them), so
 * they work without any packs. First entry = default.
 */
export const FINISHES: Record<string, Finish[]> = {
  lipstick: [
    { id: 'lowSheen', label: 'Low sheen (EA default)', shine: 'b637d262de225478' },
    { id: 'matte', label: 'Matte (no shine)', shine: null },
    { id: 'glossy', label: 'Glossy', shine: '7333de547398e80a' },
    { id: 'lipGloss', label: 'Lip gloss (wet look)', shine: '99ac505971a77282' },
  ],
  eyeshadow: [
    { id: 'matte', label: 'Matte (no shine)', shine: null },
    { id: 'sheen', label: 'Subtle sheen', shine: '2dd0a0abe0f0aa60' },
    { id: 'shimmer', label: 'Shimmer', shine: 'f9b6e71faefd551d' },
  ],
};
export const finishesFor = (slot: Slot): Finish[] => FINISHES[slot.id] ?? [];

export interface ExportItem {
  /** Shown nowhere in game, but names the part (creators see it in Sims 4 Studio). */
  name: string;
  slot: Slot;
  /** Blend (CompositionMethod 0–4). */
  method: number;
  image: Img;
  /** Shine finish (see FINISHES); ignored for slots without finishes. */
  finish?: Finish;
  /** Swatch colour shown in CAS, ARGB. */
  colour: number;
  /** JPEG thumbnail with alpha chunk (optional; CAS shows a blank swatch without). */
  thumbnail?: Uint8Array;
}

// Female + male, teen to elder: what EA's unisex makeup uses.
const TEEN_TO_ELDER_BOTH = 0x3078;
// Show in CAS (0x08) and in CAS demo (0x20). Not "allow for random", so the
// game never puts your item on townies.
const FLAGS = 0x28;

/** Average colour of the painted pixels (alpha-weighted), as opaque ARGB. */
export function swatchColour(img: Img): number {
  let r = 0, g = 0, b = 0, a = 0;
  const d = img.rgba;
  for (let i = 0; i < d.length; i += 16) {
    const w = d[i + 3];
    r += d[i] * w;
    g += d[i + 1] * w;
    b += d[i + 2] * w;
    a += w;
  }
  if (!a) return 0xff808080;
  return (0xff000000 | (Math.round(r / a) << 16) | (Math.round(g / a) << 8) | Math.round(b / a)) >>> 0;
}

// CAS colour filter: a representative colour per tag, nearest one wins.
const COLOUR_LOOKS: Record<string, [number, number, number]> = {
  Color_Red: [200, 30, 40], Color_Pink: [240, 140, 170], Color_Orange: [240, 130, 40], Color_Yellow: [240, 220, 60],
  Color_Green: [60, 160, 70], Color_Blue: [50, 90, 200], Color_Purple: [130, 60, 170], Color_Brown: [120, 75, 45],
  Color_Black: [20, 20, 20], Color_White: [245, 245, 245], Color_Gray: [128, 128, 128], Color_Burgundy: [110, 20, 40],
  Color_Beige: [215, 185, 150], Color_Gold: [200, 160, 60], Color_Teal: [30, 130, 130], Color_Magenta: [210, 40, 150],
};
export function colourTag(argb: number): number | undefined {
  const c = [(argb >> 16) & 255, (argb >> 8) & 255, argb & 255];
  let best: string | undefined;
  let bestD = Infinity;
  for (const [name, look] of Object.entries(COLOUR_LOOKS)) {
    const d = (c[0] - look[0]) ** 2 * 0.3 + (c[1] - look[1]) ** 2 * 0.59 + (c[2] - look[2]) ** 2 * 0.11;
    if (d < bestD) [best, bestD] = [name, d];
  }
  return TEMPLATES.colourTags.find((t) => t.name === best)?.value;
}

/** A fresh 64-bit id with the top bit set (the custom-content range). */
function newId(seed: string): string {
  const h = fnv64(`${seed}:${Date.now()}:${Math.random()}`);
  return (parseInt(h[0], 16) | 8).toString(16) + h.slice(1);
}

const safe = (s: string) => s.replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '') || 'Makeup';

function caspFor(item: ExportItem, creator: string, textureId: string): CaspFull {
  const t = item.slot;
  const links = [{ type: 0, group: 0, instance: '0'.repeat(16) }, { type: LRLE_TYPE, group: CC_GROUP, instance: textureId }];
  let specularIndex = 0;
  const finish = item.finish ?? finishesFor(t)[0];
  if (finish?.shine) {
    links.push({ type: SHINE, group: 0, instance: finish.shine });
    specularIndex = 2;
  }
  const colourValue = colourTag(item.colour);
  return {
    version: 46,
    presetCount: 0,
    name: `${safe(creator)}_yuMakeup${safe(t.label)}_${safe(item.name)}`,
    sortPriority: t.sortPriority,
    swatchOrder: 0,
    outfitId: parseInt(textureId.slice(8), 16) >>> 0,
    materialHash: 0x811c9dc5, // FNV-32 of nothing: "no material", as EA uses for makeup
    paramFlags: FLAGS,
    paramFlags2: 0,
    layerId: 0,
    excludePartFlags: ['0'.repeat(16), '0'.repeat(16)],
    excludeModifierRegionFlags: '0'.repeat(16),
    tags: [...(colourValue !== undefined ? [{ category: 65, value: colourValue }] : []), ...t.tags],
    price: 0,
    titleKey: 0,
    descKey: 0,
    createDescKey: 0,
    textureSpace: 0,
    bodyType: t.bodyType,
    bodySubType: 0,
    ageGender: TEEN_TO_ELDER_BOTH,
    species: t.species,
    packId: 0,
    packFlags: 0,
    reserved9: new Uint8Array(9),
    unused2: 0,
    unused3: 0,
    colours: [item.colour],
    buffResKey: 0,
    swatchIndex: 0,
    voiceEffect: '0'.repeat(16),
    materials: [0, 0, 0],
    occultBits: t.occultBits,
    unknown1: t.unknown1,
    oppositeGenderPart: '0'.repeat(16),
    fallbackPart: '0'.repeat(16),
    opacity: t.opacity,
    hue: t.hue,
    saturation: t.saturation,
    brightness: t.brightness,
    unknown2: new Uint8Array(0),
    nakedKey: 0,
    parentKey: 0,
    sortLayer: t.sortLayer,
    lods: [],
    slotKeys: new Uint8Array(2),
    textureIndex: 1,
    shadowIndex: 0,
    compositionMethod: item.method,
    regionMapIndex: 0,
    overrides: [],
    normalMapIndex: 0,
    specularIndex,
    uvOverride: t.uvOverride,
    emissionIndex: 0,
    reserved: 0,
    reserved2: 0,
    reserved3: 0,
    links,
  };
}

/** The resources for one item. */
export function itemResources(item: ExportItem, creator: string): Resource[] {
  const partId = newId(`${creator}:${item.slot.id}:${item.name}`);
  const textureId = newId(`${partId}:texture`);
  const out: Resource[] = [
    { type: CASP_TYPE, group: CC_GROUP, instance: partId, data: writeCasp(caspFor(item, creator, textureId)) },
    { type: LRLE_TYPE, group: CC_GROUP, instance: textureId, data: encodeLRLE(item.image) },
  ];
  // CAS reads the swatch picture from group 2 (and 0x102 for the large view).
  if (item.thumbnail) for (const group of [0x2, 0x102]) out.push({ type: THUMB_TYPE, group, instance: partId, data: item.thumbnail });
  return out;
}

/** One .package holding every item. */
export function buildPackage(items: ExportItem[], creator: string): Promise<Uint8Array> {
  return writePackage(items.flatMap((i) => itemResources(i, creator)));
}
