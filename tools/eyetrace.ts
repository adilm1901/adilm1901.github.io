// Which sculpt/slider/bone pose moves or stretches the eyeball vertices?
// Usage: npx tsx tools/eyetrace.ts "Sim Name" ["Other Name"...]
import { checkGameFolder, gameSources, modSources, saveFiles } from '../src/ripper/folders';
import { GameFiles } from '../src/ripper/gameFiles';
import { fileSource } from '../src/ripper/dbpf';
import { ripHead } from '../src/ripper/rip';
import { readSave, simName } from '../src/ripper/save';
import { diskFolder } from './pipeline-folder';
const game = diskFolder('C:/Games/The Sims 4');
const user = diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4');
await checkGameFolder(game);
const g = await GameFiles.load([...(await gameSources(game)), ...(await modSources(user))]);
const names = process.argv.slice(2);
for (const sv of await saveFiles(user)) {
  const save = await readSave(fileSource(sv.file));
  for (const sim of save.sims.filter((s) => names.includes(simName(s)))) {
    console.log('==', simName(sim));
    let prev: Float32Array | null = null;
    let eye: number[] = [];
    let tris: number[] = [];
    let rest: Float32Array;
    const edge = (P: Float32Array, a: number, b: number) => Math.hypot(P[a * 3] - P[b * 3], P[a * 3 + 1] - P[b * 3 + 1], P[a * 3 + 2] - P[b * 3 + 2]);
    await ripHead(g, sim, undefined, (label, geoms) => {
      const m = geoms[0];
      if (!prev) {
        // eye verts: UV in the eyeball box (top-left origin)
        rest = new Float32Array(m.positions); // after first morph; close enough for edge ratios
        for (let v = 0; v < m.uvs.length / 2; v++) { const u = m.uvs[v * 2], t = m.uvs[v * 2 + 1]; if (u > 0.002 && u < 0.098 && t > 0.25 && t < 0.3) eye.push(v); }
        const es = new Set(eye);
        for (let i = 0; i < m.indices.length; i += 3) if (es.has(m.indices[i]) && es.has(m.indices[i + 1]) && es.has(m.indices[i + 2])) tris.push(i);
        console.log('eye verts', eye.length, 'eye tris', tris.length / 1);
      }
      const P = m.positions;
      let maxMove = 0;
      if (prev) for (const v of eye) maxMove = Math.max(maxMove, Math.hypot(P[v * 3] - prev[v * 3], P[v * 3 + 1] - prev[v * 3 + 1], P[v * 3 + 2] - prev[v * 3 + 2]));
      // worst edge stretch vs the first snapshot
      let worst = 1;
      for (const i of tris) for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const r = edge(P, m.indices[i + a], m.indices[i + b]) / (edge(rest, m.indices[i + a], m.indices[i + b]) || 1e-9); worst = Math.max(worst, r, 1 / Math.max(r, 1e-9)); }
      if (maxMove > 0.002 || worst > 1.5) console.log(`  move ${maxMove.toFixed(4)} stretch ${worst.toFixed(2)}  ${label}`);
      prev = new Float32Array(P);
    });
  }
}
