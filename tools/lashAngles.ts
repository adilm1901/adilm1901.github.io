// Which way lashes leave the lid, per spot: tip minus root in mm (x outwards, y up, z forward), unmorphed head.
import { readFileSync } from 'node:fs';
import { LASH_DEFAULTS, strandsOf } from '../src/lashes/lashGeometry';
const line = JSON.parse(readFileSync('public/local/test-sim_lashline.json', 'utf8'));
for (const side of ['left', 'right'] as const) for (const t of [0, 0.25, 0.5, 0.75, 1]) {
  const [s] = strandsOf(line, { ...LASH_DEFAULTS, id: 1, side, t, row: 1 }, [{ id: 1, height: 0 }], true);
  console.log(side, t, s.centre.at(-1)!.map((v, k) => ((v - s.centre[0][k]) * 1000).toFixed(1)).join(' '));
}
