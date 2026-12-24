// How much of each lash the skin hides from the front if lashes miss the blend shapes (as lashFit.ts simulates), vs if they follow them.
// Uses the dumped Sim: preview head (public/local/test-sim.obj) and its lash line. MISS="y,z" in mm is how far the lash root is off.
import { readFileSync } from 'node:fs';
import { LASH_DEFAULTS, strandsOf } from '../src/lashes/lashGeometry';
const line = JSON.parse(readFileSync('public/local/test-sim_lashline.json', 'utf8'));
const V: number[][] = [], F: number[][] = [];
for (const l of readFileSync('public/local/test-sim.obj', 'utf8').split('\n')) { const p = l.trim().split(/\s+/); if (p[0] === 'v') V.push(p.slice(1, 4).map(Number)); if (p[0] === 'f') F.push(p.slice(1).map((x) => parseInt(x) - 1)); }
const s = 1;
const near = F.filter((f) => f.some((v) => Math.abs(V[v][1] - line.left[24].p[1] * s) < 0.03));
const front = (x: number, y: number) => { let z = -1e9; for (const [a, b, c] of near) { const A = V[a], B = V[b], C = V[c]; const d = (B[0] - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (B[1] - A[1]); if (Math.abs(d) < 1e-14) continue; const u = ((x - A[0]) * (C[1] - A[1]) - (C[0] - A[0]) * (y - A[1])) / d, v = ((B[0] - A[0]) * (y - A[1]) - (x - A[0]) * (B[1] - A[1])) / d; if (u >= 0 && v >= 0 && u + v <= 1) z = Math.max(z, A[2] + u * (B[2] - A[2]) + v * (C[2] - A[2])); } return z; };
console.log('triangles near the eyes', near.length, 'obj y', V[0][1], 'lash y', line.left[24].p[1]);
for (const miss of ['0,0', '2,0', '3.5,-1.5', '4.8,-2.4']) {
  const [dy, dz] = miss.split(',').map((x) => Number(x) / 1000);
  const out = [0.2, 0.35, 0.5, 0.65, 0.8].map((t) => { const [st] = strandsOf(line, { ...LASH_DEFAULTS, id: 1, side: 'left', t, row: 1 }, [{ id: 1, height: 0 }], false); const hid = st.centre.map((c) => front(c[0], c[1] + dy) > c[2] + dz + 1e-5); return `t${t}: ${hid.map((h) => (h ? '#' : '-')).join('')}`; });
  console.log(`miss y,z ${miss} mm  root→tip (# hidden by skin):`, out.join('  '));
}
