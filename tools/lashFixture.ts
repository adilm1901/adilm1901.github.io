// The lash set the checks use: every preset, both eyes, a main and a raised upper row, and a lower row.
import { LASH_DEFAULTS, PRESETS, type Lash, type LashRow } from '../src/lashes/lashGeometry';
export const rows: LashRow[] = [{ id: 1, height: 0 }, { id: 2, height: 2 }, { id: 3, height: 0, lid: 'lower' }];
export const lashes: Lash[] = [];
for (const side of ['left', 'right'] as const) for (let k = 0; k < 16; k++) lashes.push({ id: lashes.length + 1, side, t: k / 15, ...LASH_DEFAULTS, row: k % 5 === 4 ? 2 : 1, preset: PRESETS[k % 4].id, length: 0.7 + (k % 4) * 0.3, angle: (k - 8) * 3 });
for (const side of ['left', 'right'] as const) for (let k = 0; k < 12; k++) lashes.push({ id: lashes.length + 1, side, t: k / 11, ...LASH_DEFAULTS, row: 3, preset: PRESETS[k % 4].id, length: 0.45 + (k % 4) * 0.15, angle: (k - 6) * 3 });
