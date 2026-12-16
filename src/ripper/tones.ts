/**
 * The skintone catalogue: every skintone swatch, grouped like CAS.
 *
 * Each TONE resource carries CAS tags. Tag category 102 is "SkinHue"; its
 * values come from the game's tag list: 761 SkinHue_Red, 762 SkinHue_Yellow,
 * 763 SkinHue_Olive. CAS presents those as warm, neutral and cool. Everything
 * else (blue, green, purple and other fantasy hues, or untagged CC) goes to
 * "misc".
 */
import { parseTone } from './formats';
import { GameFiles, T } from './gameFiles';
import { argbToHex } from './skin';

export type ToneGroup = 'warm' | 'neutral' | 'cool' | 'misc';

export interface ToneSwatch {
  id: string;
  swatch: string;
  group: ToneGroup;
  /** CAS order within the list. */
  sort: number;
  /** Brightness slider range for this tone. */
  slider: { low: number; high: number; step: number };
  cc?: boolean;
  /** Where it came from ("Base game / packs" or the CC file). */
  source?: string;
}

const SKIN_HUE = 102;
/** SkinHue tag value → CAS undertone group. Change here if the labels need swapping. */
export const UNDERTONE: Record<number, ToneGroup> = { 761: 'warm', 762: 'neutral', 763: 'cool' };

export function groupOf(tags: [number, number][]): ToneGroup {
  for (const [cat, value] of tags) if (cat === SKIN_HUE && UNDERTONE[value]) return UNDERTONE[value];
  return 'misc';
}

/** Every skintone in these game files (later packages override earlier ones, like the game). */
export async function listTones(g: GameFiles): Promise<ToneSwatch[]> {
  const ids = new Set(g.all(T.TONE).map((f) => f.entry.instance));
  const out: ToneSwatch[] = [];
  for (const id of ids) {
    const f = await g.read(T.TONE, id);
    if (!f) continue;
    try {
      const tone = parseTone(f.data);
      // Skip placeholders with no texture or no swatch colour.
      if (!tone.skinTextures[0] || /^0+$/.test(tone.skinTextures[0]) || !tone.colours.length) continue;
      out.push({
        id,
        swatch: argbToHex(tone.colours[0]),
        group: groupOf(tone.tags),
        sort: tone.sortOrder,
        slider: { low: round(tone.slider.low), high: round(tone.slider.high), step: round(tone.slider.step) },
        cc: f.origin === 'cc',
        source: g.describe(f),
      });
    } catch {
      /* unreadable TONE: leave it out */
    }
  }
  return out.sort((a, b) => a.sort - b.sort);
}

const round = (x: number) => Math.round(x * 1e4) / 1e4;
