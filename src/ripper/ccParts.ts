/**
 * Makeup and skin-detail items found in CC packages, for trying on in the
 * painter next to your own layers.
 *
 * Only parts for slots the painter has a layer for are listed, because an item
 * is shown by standing in for that layer: same place in the draw order, but
 * with the item's own texture and its own in-game blend.
 */
import { readCasp } from '../pack/casp';
import { SLOTS } from '../pack/makeup';
import type { LayerId } from '../config';
import { T, type GameFiles } from './gameFiles';
import { readImage } from './rip';
import { argbToHex } from './skin';
import type { Img } from './textures';

export interface CcSwatch {
  id: string;
  /** CAS swatch colour, or null when the item has none. */
  colour: string | null;
  method: number;
  texture: string | null;
}

export interface CcItem {
  key: string;
  name: string;
  /** Path of the .package it came from. */
  source: string;
  layer: LayerId;
  slotLabel: string;
  swatches: CcSwatch[];
}

const SHOW_IN_CAS = 0x08;
const slotOf = new Map(SLOTS.map((s) => [s.bodyType, s]));

/** Part names are written for creators ("Velvet_MatteLips"): split them into words. */
function niceName(stem: string): string {
  const words = stem.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
  return words || 'Unnamed item';
}
/** Swatches of one item share a name up to the last "_": "…_Velvet_Red", "…_Velvet_03". */
const stemOf = (name: string) => name.replace(/_[^_]*$/, '') || name;

/**
 * List the items. Parts are read a batch at a time: a big Mods folder has
 * thousands, one after another is slow and all at once floods the browser.
 */
export async function listCcItems(g: GameFiles, onProgress?: (done: number, total: number) => void): Promise<CcItem[]> {
  const paths = new Map(g.packages.map((p) => [p.pkg, p.path]));
  const parts = g.all(T.CASP).filter((f) => f.origin === 'cc');
  const items = new Map<string, CcItem>();
  const BATCH = 64;
  for (let i = 0; i < parts.length; i += BATCH) {
    const read = await Promise.all(
      parts.slice(i, i + BATCH).map(async (f) => {
        try {
          return { f, c: readCasp(await f.pkg.read(f.entry)) };
        } catch {
          return null; // a damaged or unknown-version part: the game's problem, not ours
        }
      }),
    );
    for (const r of read) {
      const slot = r && slotOf.get(r.c.bodyType);
      if (!r || !slot || !(r.c.paramFlags & SHOW_IN_CAS)) continue;
      const source = paths.get(r.f.pkg) ?? r.f.pkg.name;
      const stem = stemOf(r.c.name);
      const key = `${source}|${r.c.bodyType}|${stem}`;
      let item = items.get(key);
      if (!item) items.set(key, (item = { key, name: niceName(stem), source, layer: slot.layers[0] as LayerId, slotLabel: slot.label, swatches: [] }));
      if (item.swatches.some((s) => s.id === r.f.entry.instance)) continue; // same file twice in Mods
      const tex = r.c.links[r.c.textureIndex];
      item.swatches.push({
        id: r.f.entry.instance,
        colour: r.c.colours.length ? argbToHex(r.c.colours[0]) : null,
        method: r.c.compositionMethod,
        texture: tex && tex.instance !== '0'.repeat(16) ? tex.instance : null,
      });
    }
    onProgress?.(Math.min(i + BATCH, parts.length), parts.length);
  }
  return [...items.values()].sort((a, b) => a.slotLabel.localeCompare(b.slotLabel) || a.name.localeCompare(b.name));
}

export async function ccTexture(g: GameFiles, s: CcSwatch): Promise<Img | null> {
  return s.texture ? ((await readImage(g, s.texture))?.img ?? null) : null;
}
