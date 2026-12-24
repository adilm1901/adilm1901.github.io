// Does the app's lash preview match the full game simulation (tools/lashNearest.ts) on the Sim it was made for? Args: e2e folder, self folder (<k>/m0_sim<k>.json).
// Also counts how much of each column's lower half is under the skin seen from the front, in both. No Sim names.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { buildSheets, RUNGS } from '../src/lashes/lashSheet';
import { lashes, rows } from './lashFixture';
const [e2e, self] = process.argv.slice(2); 
for (const k of readdirSync(self)) { const f = `${self}/${k}/m0_sim${k}.json`; if (!existsSync(f)) continue; const j = JSON.parse(readFileSync(f, 'utf8')); const built = buildSheets(JSON.parse(readFileSync(`${e2e}/line${k}.json`, 'utf8')), lashes, rows);
  const covered = (p: number[]) => { let z = -1; const P = j.head; for (let t = 0; t < j.hi.length; t += 3) { const [a, b, c] = [0, 1, 2].map((q) => j.hi[t + q] * 3); const x1 = P[a] - p[0], y1 = P[a + 1] - p[1], x2 = P[b] - p[0], y2 = P[b + 1] - p[1], x3 = P[c] - p[0], y3 = P[c + 1] - p[1]; const A = x2 * y3 - x3 * y2, B = x3 * y1 - x1 * y3, C = x1 * y2 - x2 * y1, S = A + B + C; if (Math.abs(S) < 1e-12 || Math.min(A / S, B / S, C / S) < 0) continue; z = Math.max(z, (A * P[a + 2] + B * P[b + 2] + C * P[c + 2]) / S); } return z > p[2] + 0.0002; };
  let v = 0; const err: number[][] = Array.from({ length: RUNGS }, () => []); const main = (r: number) => r !== 2; const hid = { game: Array(RUNGS).fill(0), app: Array(RUNGS).fill(0) }; let n = 0;
  for (const s of built.sheets) { s.shown.forEach((p, i) => { const q = [0, 1, 2].map((c) => j.near[(v + i) * 3 + c]); const r = i % RUNGS; err[r].push(Math.hypot(...p.map((x, c) => x - q[c])) * 1000); if (main(s.row)) { if (!r) n++; if (covered(q)) hid.game[r]++; if (covered([...p])) hid.app[r]++; } }); v += s.rest.length * 2; }
  console.log(`sim ${k}: preview vs game mm, root->tip: ${err.map((e) => (e.reduce((a, b) => a + b) / e.length).toFixed(2)).join(' ')} | unraised points under skin (of ${n}) game ${hid.game.join(' ')} app ${hid.app.join(' ')}`); }
