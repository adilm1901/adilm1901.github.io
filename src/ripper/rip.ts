/**
 * Rips one Sim's head: the head mesh with their sculpts and face sliders
 * applied, their composited skin texture, and a report of exactly which
 * skintone/overlay/parts were used and whether each was base game or CC.
 */
import { findLashLine, type LashLine } from './lashLine';
import { fnv64, type Key } from './bytes';
import {
  caspMeshes,
  parseBgeo,
  parseBond,
  parseCasp,
  parseDmap,
  parseGeom,
  parseRig,
  parseSculpt,
  parseSmod,
  parseTone,
  type Geom,
  type Tone,
} from './formats';
import { GameFiles, T, type Found } from './gameFiles';
import { applyBgeo, applyBond, applyDmap, Skeleton } from './morph';
import { COMBINED_TUNING, parseModifierTuning, tuningFor, type ModifierTuning } from './tuning';
import { FEMALE, simName, type SaveSim } from './save';
import { argbToHex, compositeSkin, resize } from './skin';
import { decodeDDS, decodeLRLE, decodeRLE2, type Img } from './textures';

export interface RipMesh {
  name: string;
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
}

export interface Credit {
  /** What it is, e.g. "Skintone". */
  what: string;
  /** Its name/id. */
  name: string;
  /** "Base game / packs" or "CC: Mods/…". */
  source: string;
  cc: boolean;
}

export interface RipReport {
  sim: string;
  credits: Credit[];
  skintone?: SkinInfo;
  sculpts: { applied: number; total: number };
  sliders: { applied: number; total: number };
  /** Things we couldn't apply (shown to the user so the result isn't silently wrong). */
  notes: string[];
}

export interface SkinInfo {
  id: string;
  swatch?: string;
  hue: number;
  saturation: number;
  opacity: number;
  cc: boolean;
  source: string;
  /** Brightness shift used (the CAS skintone slider). */
  shift: number;
}

export interface RipResult {
  meshes: RipMesh[];
  skin: Img | null;
  /** The plain skintone texture (no detail shading), for users who want it. */
  skinTone: Img | null;
  /** Skintone-independent face shading, kept so the skin can be rebuilt for another tone. */
  details: Img | null;
  /** The Sim's eye colour texture (iris + sclera), laid over the finished skin. */
  eyes: Img | null;
  /** Upper lash lines for lash mode, or null if the eyelids weren't found. */
  lashLine: LashLine | null;
  /** The Sim's eyebrows, drawn as their own layer at the eyebrow sort layer. */
  brows: Img | null;
  age: number;
  gender: number;
  report: RipReport;
}

// Age/gender skin detail maps the game layers under every skintone
// (neutral physique column of SimRipper's table).
const DETAILS: Record<string, [string, string?]> = {
  baby: ['0a11c0657fbdb54f'],
  toddler: ['d19e353a4001ec4d'],
  child: ['9cb2c5c93e357c62'],
  'teen-m': ['48f11375333edb51', 'a062af087257c3aa'],
  'ya-m': ['58f8275474e1ae00', 'a3ec609a2dab31d3'],
  'adult-m': ['308855b3bff0e848', '265b16fa4e7da19b'],
  'elder-m': ['24dff8e30dc7e5dc', '25ebbd9bed791d4f'],
  'teen-f': ['737a5ff0eb729888', 'f85fb112905485db'],
  'ya-f': ['36c865290b1f4e79', '0a136ca1147b1772'],
  'adult-f': ['59093c1074e2c911', '53f13b3669333a6a'],
  'elder-f': ['2356abe32ac4c255', '1e1930ae6138725e'],
};

function ageKey(sim: SaveSim): string {
  const g = sim.gender === FEMALE ? 'f' : 'm';
  switch (sim.age) {
    case 0x1:
    case 0x80:
      return 'baby';
    case 0x2:
      return 'toddler';
    case 0x4:
      return 'child';
    case 0x8:
      return `teen-${g}`;
    case 0x10:
      return `ya-${g}`;
    case 0x20:
      return `adult-${g}`;
    default:
      return `elder-${g}`;
  }
}

const EYE_COLOR = 35;
const EYEBROWS = 34;

function rigName(sim: SaveSim): string {
  if (sim.age === 0x80 || sim.age === 0x1) return 'iuRig';
  if (sim.age === 0x2) return 'puRig';
  if (sim.age === 0x4) return 'cuRig';
  return 'auRig';
}

/** Any image the game might store under this instance, in the order the game prefers. */
export async function readImage(g: GameFiles, id: string): Promise<{ img: Img; found: Found } | null> {
  for (const type of [T.LRLE, T.RLE2, T.DST, T.DDS_RAW]) {
    const f = await g.read(type, id);
    if (!f) continue;
    try {
      const img = type === T.LRLE ? decodeLRLE(f.data) : type === T.RLE2 ? decodeRLE2(f.data) : decodeDDS(f.data);
      return { img, found: f };
    } catch {
      /* try the next format */
    }
  }
  return null;
}

/** Debug hook: called after each sculpt/slider/bone pose with the meshes as they now are. */
export type RipTrace = (label: string, geoms: Geom[]) => void;

export async function ripHead(g: GameFiles, sim: SaveSim, onStep?: (msg: string) => void, trace?: RipTrace): Promise<RipResult> {
  const step = (m: string) => onStep?.(m);
  const notes: string[] = [];
  const credits: Credit[] = [];
  const credit = (what: string, name: string, f: Found) =>
    credits.push({ what, name, source: g.describe(f), cc: f.origin === 'cc' });

  // ---- 1. Head part and mesh ----------------------------------------------------------
  step('Finding the head');
  const outfit = sim.outfits[0];
  if (!outfit) throw new Error(`${simName(sim)} has no outfits saved.`);
  let geoms: { geom: Geom; name: string }[] = [];
  const missingHead: string[] = [];
  if (!outfit.parts.some((p) => p.bodyType === 3)) throw new Error(`${simName(sim)}'s save data has no head part.`);
  for (const part of outfit.parts) {
    if (part.bodyType !== 3) continue; // 3 = Head
    const f = await g.read(T.CASP, part.id);
    if (!f) {
      missingHead.push(part.id);
      continue;
    }
    const casp = parseCasp(f.data);
    credit('Head mesh', casp.name, f);
    const seen = new Set<string>();
    for (const k of caspMeshes(casp)) {
      const id = `${k.group}:${k.instance}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const mf = await g.read(T.GEOM, k.instance, k.group);
      if (mf) geoms.push({ geom: parseGeom(mf.data), name: casp.name });
    }
  }
  // A head's LOD 0 also holds the mouth interior (a different shader). Keep only
  // skin-shaded meshes: those are what the skin texture and makeup cover.
  const SIM_SKIN = 0x548394b9;
  const skinned = geoms.filter(({ geom }) => geom.shader === SIM_SKIN);
  if (skinned.length) geoms = skinned;
  if (!geoms.length) {
    if (missingHead.length)
      throw new Error(
        `${simName(sim)}'s head (part ${missingHead.join(', ')}) isn't in the game files that were read. ` +
          `Check the game folder is your real install, and that any CC head or occult pack they use is installed.`,
      );
    throw new Error(`${simName(sim)}'s head part has no mesh in the game files.`);
  }
  // Keep the original positions to weld normals across UV seams later.
  const rest = geoms.map(({ geom }) => new Float32Array(geom.positions));
  // What blend shapes alone add to each vertex: lashes need it (see lashes/lashFollow.ts).
  const blend = rest.map((r) => new Float32Array(r.length));

  // ---- 2. Sculpts and face sliders ----------------------------------------------------
  step('Applying sculpts and sliders');
  type Bond = { adjusts: ReturnType<typeof parseBond>; weight: number; label: string };
  let label = '';
  const bonds: Bond[] = [];
  let sculptsApplied = 0;
  const sculptTextures: { order: number; id: string }[] = [];
  // The game stacks sculpt shading textures in this region order (cheeks first, eyes last).
  const REGION_ORDER: Record<number, number> = { 3: 1, 6: 2, 5: 3, 4: 4, 2: 5, 1: 6, 0: 7 };
  let slidersApplied = 0;
  let dmapsSkipped = 0;
  let switchedOff = 0;

  // How strongly the game applies each slider for this age/gender (CC sliders: 1).
  const tuning = tuningFor(await modifierTuning(g), sim.age, sim.gender);
  if (!tuning) notes.push("The game's slider tuning wasn't found, so every slider is applied at full scale.");

  const useMorph = async (bgeoKey: Key | undefined, bondKey: Key | undefined, weight: number, dmapKey: Key | undefined) => {
    let used = false;
    if (dmapKey) {
      const f = await g.read(T.DMAP, dmapKey.instance, dmapKey.group);
      const map = f ? parseDmap(f.data) : null;
      if (map) {
        geoms.forEach(({ geom }, i) => {
          if (applyDmap(geom, map, weight, rest[i]) > 0) used = true;
        });
        if (!used) dmapsSkipped++;
      }
    }
    if (bgeoKey) {
      const f = await g.read(T.BGEO, bgeoKey.instance, bgeoKey.group);
      if (f) {
        const b = parseBgeo(f.data);
        geoms.forEach(({ geom }, i) => {
          const before = new Float32Array(geom.positions);
          if (applyBgeo(geom, b, weight) > 0) used = true;
          for (let k = 0; k < before.length; k++) blend[i][k] += geom.positions[k] - before[k];
        });
      }
    }
    if (bondKey) {
      const f = await g.read(T.BOND, bondKey.instance, bondKey.group);
      if (f) {
        bonds.push({ adjusts: parseBond(f.data), weight, label });
        used = true;
      }
    }
    return used;
  };

  // Saves can hold modifier keys with no matching resource anywhere (old
  // leftovers, or packs/CC not installed). The game can't apply those either,
  // so they're reported apart instead of counted as "not applied".
  let unknown = 0;
  let sculptsFound = 0;
  let slidersFound = 0;
  for (const id of sim.sculpts) {
    const f = await g.read(T.SCULPT, id);
    if (!f) {
      unknown++;
      continue;
    }
    sculptsFound++;
    if (f.origin === 'cc') credit('Sculpt', id, f);
    const s = parseSculpt(f.data);
    label = `sculpt ${id}${f.origin === 'cc' ? ' ' + g.describe(f) : ''}`;
    if (await useMorph(s.bgeo, s.bond, 1, s.dmapShape)) sculptsApplied++;
    trace?.(label, geoms.map((x) => x.geom));
    if (s.texture) sculptTextures.push({ order: REGION_ORDER[s.region] ?? 8, id: s.texture.instance });
  }
  for (const m of sim.faceModifiers) {
    const f = await g.read(T.SMOD, m.key);
    if (!f) {
      unknown++;
      continue;
    }
    slidersFound++;
    if (f.origin === 'cc') credit('Face slider', m.key, f);
    const s = parseSmod(f.data);
    const scale = tuning?.scales.get(m.key) ?? 1;
    if (scale === 0) {
      // The game turns this slider off for this age (e.g. a child-only slider on an adult).
      switchedOff++;
      continue;
    }
    label = `slider ${m.key} amt ${m.amount.toFixed(3)} scale ${scale}${f.origin === 'cc' ? ' ' + g.describe(f) : ''}`;
    if (await useMorph(s.bgeo, s.bond, m.amount * scale, s.dmapShape)) slidersApplied++;
    trace?.(label, geoms.map((x) => x.geom));
  }

  if (bonds.length) {
    const rf = await g.read(T.RIG, fnv64(rigName(sim)));
    if (!rf) notes.push('Skeleton not found, so bone-based sliders (e.g. eye spacing) were skipped.');
    else {
      const sk = new Skeleton(parseRig(rf.data));
      let missing = 0;
      for (const b of bonds) {
        for (const { geom } of geoms) missing += applyBond(geom, sk, b.adjusts, b.weight).missingBones;
        trace?.('bond of ' + b.label, geoms.map((x) => x.geom));
      }
      if (missing) notes.push(`${missing} bone adjustment(s) target bones outside the head (such as CC tongue sliders), so they don't change the face.`);
    }
  }
  if (unknown) notes.push(`${unknown} sculpt/slider value(s) in the save point to content that isn't in your game files (removed CC or a pack you don't have), so the game skips them too.`);
  if (switchedOff) notes.push(`${switchedOff} slider(s) are switched off by the game for this age, so they were skipped like in game.`);
  if (dmapsSkipped) notes.push(`${dmapsSkipped} displacement map(s) didn't reach any vertex of this head mesh.`);

  // ---- 3. Skin --------------------------------------------------------------------------
  step('Building the skin');
  // Face shading that doesn't depend on the skintone: sculpt textures, then the
  // age/gender detail map (it has holes where the sculpt shading shows through).
  const [detailId, detailOverlayId] = DETAILS[ageKey(sim)];
  const detail = await readImage(g, detailId);
  const detailOverlay = detailOverlayId ? await readImage(g, detailOverlayId) : null;
  sculptTextures.sort((a, b) => a.order - b.order);
  let details: Img | null = null;
  for (const st of sculptTextures) {
    const t = await readImage(g, st.id);
    if (t) details = details ? over(details, resize(t.img, details.width, details.height)) : t.img;
  }
  if (detail) details = details ? over(details, resize(detail.img, details.width, details.height)) : detail.img;
  if (details && detailOverlay) details = over(details, resize(detailOverlay.img, details.width, details.height));

  // Eye colour (body type 35): the Sim's chosen swatch is one texture with the
  // iris *and* sclera, laid over the eyeball area. It goes on after the skin so
  // skintone and brightness never tint the eyes.
  let eyes: Img | null = null;
  const eyePart = outfit.parts.find((p) => p.bodyType === EYE_COLOR);
  if (eyePart) {
    const ef = await g.read(T.CASP, eyePart.id);
    const ec = ef ? parseCasp(ef.data) : null;
    const tex = ec?.links[ec.textureIndex];
    const img = tex ? await readImage(g, tex.instance) : null;
    if (img) {
      eyes = img.img;
      credit('Eye colour', ec!.name, ef!);
    } else notes.push("The Sim's eye colour wasn't found, so the eyes show the skin's default eyes.");
  }

  // Eyebrows (body type 34): each swatch is its own coloured texture. Kept
  // apart from the skin so the painter can draw them above the makeup that
  // sits under brows in game, and below face paint.
  let brows: Img | null = null;
  const browPart = outfit.parts.find((p) => p.bodyType === EYEBROWS);
  if (browPart) {
    const bf = await g.read(T.CASP, browPart.id);
    const bc = bf ? parseCasp(bf.data) : null;
    const tex = bc?.links[bc.textureIndex];
    const img = tex ? await readImage(g, tex.instance) : null;
    if (img) {
      brows = img.img;
      credit('Eyebrows', bc!.name, bf!);
    } else notes.push("The Sim's eyebrows weren't found, so the head has none.");
  }

  const built = await buildSkin(g, sim.skinTone, sim.skinToneShift, details, sim.age, sim.gender, eyes);
  credits.push(...built.credits);
  notes.push(...built.notes);
  const skin = built.skin;
  const skinTone = built.toneTexture;
  const toneInfo = built.info;

  // ---- 4. Output -------------------------------------------------------------------------
  const meshes = geoms.map(({ geom, name }, i) => ({
    name,
    positions: geom.positions,
    normals: weldedNormals(geom.positions, geom.indices, rest[i]),
    uvs: geom.uvs,
    indices: geom.indices,
  }));
  // Where lashes go: each upper eyelid's edge, with the lid's rig data (see lashLine.ts).
  const lashLine = findLashLine(geoms.map(({ geom }, i) => ({ geom, rest: rest[i], normals: meshes[i].normals, blend: blend[i] })));
  if (lashLine) lashLine.gender = sim.gender === FEMALE ? 'female' : 'male';
  if (!lashLine) notes.push("Couldn't find the eyelid edges, so lash mode isn't available for this Sim.");
  return {
    meshes,
    lashLine,
    skin,
    skinTone,
    details,
    eyes,
    brows,
    age: sim.age,
    gender: sim.gender,
    report: {
      sim: simName(sim),
      credits,
      skintone: toneInfo,
      sculpts: { applied: sculptsApplied, total: sculptsFound },
      sliders: { applied: slidersApplied, total: slidersFound - switchedOff },
      notes,
    },
  };
}

/** Alpha-composite b over a (same size assumed after resize by caller). */
function over(a: Img, b: Img): Img {
  if (a.width !== b.width || a.height !== b.height) return a;
  const rgba = new Uint8ClampedArray(a.rgba);
  for (let i = 0; i < rgba.length; i += 4) {
    const t = b.rgba[i + 3] / 255;
    for (let j = 0; j < 3; j++) rgba[i + j] = rgba[i + j] * (1 - t) + b.rgba[i + j] * t;
  }
  return { ...a, rgba };
}

/**
 * Smooth normals that ignore UV seams: vertices that started at the same spot
 * share one normal, so the morphed head has no visible seam lines.
 */
function weldedNormals(pos: Float32Array, idx: Uint32Array, rest: Float32Array): Float32Array {
  const n = pos.length / 3;
  const group = new Int32Array(n);
  const keyToGroup = new Map<string, number>();
  for (let v = 0; v < n; v++) {
    const k = `${rest[v * 3].toFixed(5)},${rest[v * 3 + 1].toFixed(5)},${rest[v * 3 + 2].toFixed(5)}`;
    let gi = keyToGroup.get(k);
    if (gi === undefined) keyToGroup.set(k, (gi = keyToGroup.size));
    group[v] = gi;
  }
  const acc = new Float32Array(keyToGroup.size * 3);
  for (let t = 0; t < idx.length; t += 3) {
    const [a, b, c] = [idx[t], idx[t + 1], idx[t + 2]];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2];
    const vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; // area-weighted
    for (const v of [a, b, c]) {
      acc[group[v] * 3] += nx;
      acc[group[v] * 3 + 1] += ny;
      acc[group[v] * 3 + 2] += nz;
    }
  }
  const out = new Float32Array(n * 3);
  for (let v = 0; v < n; v++) {
    const gi = group[v] * 3;
    const l = Math.hypot(acc[gi], acc[gi + 1], acc[gi + 2]) || 1;
    out[v * 3] = acc[gi] / l;
    out[v * 3 + 1] = acc[gi + 1] / l;
    out[v * 3 + 2] = acc[gi + 2] / l;
  }
  return out;
}

const tuningCache = new WeakMap<GameFiles, Promise<ModifierTuning[]>>();

/** Slider tuning from every combined-tuning resource, read once per set of game files. */
function modifierTuning(g: GameFiles): Promise<ModifierTuning[]> {
  let p = tuningCache.get(g);
  if (!p) {
    p = (async () => {
      const found = g.all(COMBINED_TUNING).filter((f) => f.origin === 'game');
      return parseModifierTuning(await Promise.all(found.map((f) => f.pkg.read(f.entry))));
    })();
    tuningCache.set(g, p);
  }
  return p;
}

const toneCache = new WeakMap<GameFiles, Map<string, Promise<{ img: Img; found: Found } | null>>>();
async function cachedImage(g: GameFiles, id: string) {
  let m = toneCache.get(g);
  if (!m) toneCache.set(g, (m = new Map()));
  let p = m.get(id);
  if (!p) m.set(id, (p = readImage(g, id)));
  return p;
}

/**
 * The skin for one skintone at one brightness, over a Sim's face details.
 * WHY separate from the rip: the skintone panel calls it again whenever you
 * pick another tone or move the brightness slider, without re-ripping.
 */
export async function buildSkin(
  g: GameFiles,
  toneId: string,
  shift: number,
  details: Img | null,
  age: number,
  gender: number,
  eyes: Img | null = null,
): Promise<{ skin: Img | null; toneTexture: Img | null; info?: SkinInfo; credits: Credit[]; notes: string[] }> {
  const credits: Credit[] = [];
  const notes: string[] = [];
  const credit = (what: string, name: string, f: Found) => credits.push({ what, name, source: g.describe(f), cc: f.origin === 'cc' });
  const tf = await g.read(T.TONE, toneId);
  if (!tf) {
    notes.push(`Skintone ${toneId} not found (CC skintone that's no longer installed?).`);
    return { skin: null, toneTexture: null, credits, notes };
  }
  const tone: Tone = parseTone(tf.data);
  credit('Skintone', toneId, tf);
  const info: SkinInfo = {
    id: toneId,
    swatch: tone.colours[0] !== undefined ? argbToHex(tone.colours[0]) : undefined,
    hue: tone.hue,
    saturation: tone.saturation,
    opacity: tone.opacity,
    cc: tf.origin === 'cc',
    source: g.describe(tf),
    shift,
  };
  const colour = tone.skinTextures[0] ? await cachedImage(g, tone.skinTextures[0]) : null;
  if (!colour) {
    notes.push('The skintone has no readable texture.');
    return { skin: null, toneTexture: null, info, credits, notes };
  }
  credit('Skintone texture', tone.skinTextures[0], colour.found);
  const ageGender = age | gender;
  const ov = tone.overlays.find((o) => (o.ageGender & ageGender) === ageGender) ?? tone.overlays[0];
  const overlay = ov ? await cachedImage(g, ov.texture) : null;
  if (overlay) credit('Skintone overlay', ov!.texture, overlay.found);
  let skin = compositeSkin(colour.img, details, tone, overlay?.img ?? null, shift);
  if (eyes) skin = over(skin, resize(eyes, skin.width, skin.height));
  return { skin, toneTexture: colour.img, info, credits, notes };
}
