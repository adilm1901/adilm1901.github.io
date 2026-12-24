// End to end: rip each custom Sim with the app's code, export lashes, and check how the package lands once the game's nearest-point rule moves it.
// "rip <out>" (SHARD=i/n) writes line<i>.json + lash<i>.package; "build <out>" re-exports from those lines; "check <out>" tests every designer x wearer of the same frame. No Sim names.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gameSources, modSources, saveFiles } from '../src/ripper/folders';
import { GameFiles } from '../src/ripper/gameFiles';
import { fileSource, Package } from '../src/ripper/dbpf';
import { parseGeom } from '../src/ripper/formats';
import { ripHead } from '../src/ripper/rip';
import { isHuman, readSave } from '../src/ripper/save';
import { lashes, rows } from './lashFixture';
import { RUNGS } from '../src/lashes/lashSheet';
import { lashResources } from '../src/lashes/lashExport';
import type { LashLine } from '../src/ripper/lashLine';
import { writePackage } from '../src/pack/dbpf';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const [mode, out] = process.argv.slice(2);

if (mode === 'rip') {
  const user = diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4');
  const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(user))]);
  const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number); let i = -1;
  for (const sv of await saveFiles(user)) for (const sim of (await readSave(fileSource(sv.file))).sims.filter((s) => s.custom && isHuman(s) && s.age >= 8 && s.age < 0x80)) {
    if (++i % parts !== part) continue;
    const { lashLine: line } = await ripHead(g, sim); if (!line) { console.log(`sim ${i}: NO LASH LINE`); continue; }
    writeFileSync(`${out}/line${i}.json`, JSON.stringify(line));
    writeFileSync(`${out}/lash${i}.package`, await writePackage(lashResources({ name: 'E2E', creator: 'Tester', line, lashes, rows })));
    console.log(`sim ${i} ${line.gender}: saved, head points kept ${line.skin!.rest.length / 3}, line file ${Math.round(JSON.stringify(line).length / 1024)} KB`);
  }
} else if (mode === 'build') { // re-export from the saved line files
  for (const f of readdirSync(out)) { const m = f.match(/^line(\d+)/); if (m) writeFileSync(`${out}/lash${m[1]}.package`, await writePackage(lashResources({ name: 'E2E', creator: 'Tester', line: JSON.parse(readFileSync(`${out}/${f}`, 'utf8')), lashes, rows }))); }
} else {
  const L = new Map<number, LashLine>(); for (const f of readdirSync(out)) { const m = f.match(/^line(\d+)/); if (m) L.set(+m[1], JSON.parse(readFileSync(`${out}/${f}`, 'utf8'))); }
  // Sheets: columns of RUNGS points, root first, each sheet stored twice (both faces). Compare each column with how it was designed, after the wearer's face moves it.
  const stat = { own: { root: [] as number[], len: [] as number[], tilt: [] as number[], twist: [] as number[] }, other: { root: [] as number[], len: [] as number[], tilt: [] as number[], twist: [] as number[] } }; let pinned = 0, cols = 0; const want = [...L.values()].reduce((n, A) => n + 2 * [A.anchors!, A.lower!.anchors!].reduce((m, a) => m + a.left.length + a.right.length, 0), 0); // both faces
  for (const [a, A] of L) {
    const p = await Package.open(await nodeSource(`${out}/lash${a}.package`)); const g = parseGeom(await p.read(p.entries.find((e) => e.type === 0x015a1849)!)); const n = g.positions.length / 3; const P = (v: number) => [0, 1, 2].map((c) => g.positions[v * 3 + c]);
    for (const [w, W] of L) {
      if (W.gender !== A.gender) continue; const st = a === w ? stat.own : stat.other; const R = W.skin!.rest, B = W.skin!.blend;
      const near = (q: number[]) => { let b = 1e9, at = 0; for (let k = 0; k < R.length; k += 3) { const d = (R[k] - q[0]) ** 2 + (R[k + 1] - q[1]) ** 2 + (R[k + 2] - q[2]) ** 2; if (d < b) (b = d), (at = k); } return { d: Math.sqrt(b), m: [B[at], B[at + 1], B[at + 2]] }; };
      const spots = [...W.left, ...W.right, ...W.anchors!.left, ...W.anchors!.right, ...W.lower!.left, ...W.lower!.right, ...W.lower!.anchors!.left, ...W.lower!.anchors!.right].flatMap((p) => [p, ...(p.up ?? [])]); // the wearer's lid skin
      const lidAt = (q: number[]) => { let b = 1e9, at = spots[0]; for (const s of spots) { const d = Math.hypot(...s.rest.map((x, c) => x - q[c])); if (d < b) (b = d), (at = s); } return at.blend!; };
      let prev: number[] | null = null;
      for (let c = 0; c < n; c += RUNGS) {
        const q = Array.from({ length: RUNGS }, (_, r) => P(c + r)); const moved = q.map((x, r) => { const m = near(x).m, f = ((g.tags![c + r] >> 16) & 255) / 63; return x.map((v, k) => v + f * m[k]); });
        if (a === w) { cols++; if (near(q[0]).d < 1e-5) pinned++; }
        const lid = lidAt(q[0]); st.root.push(Math.hypot(...moved[0].map((v, k) => v - q[0][k] - lid[k])) * 1000);
        const run = (z: number[][]) => z.reduce((t, x, i) => (i ? t + Math.hypot(...x.map((v, k) => v - z[i - 1][k])) : 0), 0); st.len.push(run(moved) / run(q));
        const pitch = (z: number[][]) => { const d = z[RUNGS - 1].map((v, k) => v - z[0][k]); return (Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180) / Math.PI; }; const t = pitch(moved) - pitch(q); st.tilt.push(t);
        const shift = moved[RUNGS - 1].map((v, k) => v - q[RUNGS - 1][k]); if (prev && Math.hypot(...q[0].map((v, k) => v - P(c - RUNGS)[k])) < 0.006) st.twist.push(Math.hypot(...shift.map((v, k) => v - prev![k])) * 1000); prev = shift;
      }
    }
  }
  const q = (x: number[]) => { const s = [...x].sort((i, j) => i - j); return `p5 ${s[Math.floor(x.length * 0.05)].toFixed(2)} median ${s[Math.floor(x.length / 2)].toFixed(2)} p95 ${s[Math.floor(x.length * 0.95)].toFixed(2)} max ${s.at(-1)!.toFixed(2)}`; };
  console.log(`columns pinned exactly to a head point: ${pinned}/${cols} (raised rows are not)`);
  if (pinned !== want) throw new Error('Main-row roots are not on the head points');
  if (+q(stat.own.root).split(' ')[3] > 0.3) throw new Error('Roots drift off the lid');
  for (const [k, s] of Object.entries(stat)) console.log(`${k} Sim | root off the lid mm: ${q(s.root)} | length x: ${q(s.len)} | tilt change deg: ${q(s.tilt)} | neighbouring tips move apart mm: ${q(s.twist)}`);
}
