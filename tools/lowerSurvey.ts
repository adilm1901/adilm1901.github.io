// How installed CC builds LOWER lashes: which head points the sheets root on, direction, length and fade. Also lists the head's lower-lid rows by UV. Args: packages. No creator names printed.
import { gameSources, modSources, saveFiles } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { fileSource, Package } from '../src/ripper/dbpf';
import { fnv32 } from '../src/ripper/bytes';
import { parseCasp, parseGeom, caspMeshes, type Geom } from '../src/ripper/formats';
import { FEMALE, isHuman, MALE, readSave } from '../src/ripper/save';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const user = diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4');
const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(user))]);
const heads: Record<string, Geom> = {};
for (const sv of await saveFiles(user)) for (const sim of (await readSave(fileSource(sv.file))).sims.filter((s) => s.custom && isHuman(s) && s.age >= 8 && s.age < 0x80)) { const k = sim.gender === FEMALE ? 'female' : 'male'; if (heads[k]) continue; const hp = sim.outfits[0]?.parts.find((p) => p.bodyType === 3); const f = hp && (await g.read(T.CASP, hp.id)); if (!f) continue; for (const m of caspMeshes(parseCasp(f.data))) { const d = await g.read(T.GEOM, m.instance, m.group); if (d) { const x = parseGeom(d.data); if (x.shader === 0x548394b9) heads[k] ??= x; } } }
void MALE;
const f1 = (x: number) => (x * 1000).toFixed(1);
for (const [k, h] of Object.entries(heads)) { const lo = fnv32('b__L_LoLid__') >>> 0, up = fnv32('b__L_UpLid__') >>> 0; const w = (v: number, b: number) => [0, 1, 2, 3].reduce((t, i) => t + (h.boneHashes[h.boneIdx![v * 4 + i]] >>> 0 === b ? h.boneWeight![v * 4 + i] : 0), 0);
  const seen = new Set<string>(), vs: number[] = []; for (let v = 0; v < h.positions.length / 3; v++) { const q = [0, 1, 2].map((c) => h.positions[v * 3 + c].toFixed(5)).join(); if (seen.has(q)) continue; seen.add(q); if (w(v, lo) > 0.05 && w(v, lo) >= w(v, up)) vs.push(v); }
  vs.sort((a, b) => h.uvs[a * 2 + 1] - h.uvs[b * 2 + 1]); console.log(`\n${k} head, lower-lid points by UV v (x y z mm, weight):`); let row: number[] = []; const flush = () => { if (row.length) console.log(`v ${h.uvs[row[0] * 2 + 1].toFixed(4)}: ${row.sort((a, b) => h.positions[a * 3] - h.positions[b * 3]).map((v) => `${f1(h.positions[v * 3])},${f1(h.positions[v * 3 + 1])},${f1(h.positions[v * 3 + 2])}(${w(v, lo).toFixed(2)})`).join(' ')}`); row = []; };
  for (const v of vs) { if (row.length && h.uvs[v * 2 + 1] - h.uvs[row[0] * 2 + 1] > 0.0006) flush(); row.push(v); } flush(); }
const H = heads.female; const N = H.positions.length / 3;
for (const [n, file] of process.argv.slice(2).entries()) { const p = await Package.open(await nodeSource(file)); let m: Geom | null = null; for (const e of p.entries.filter((e) => e.type === T.GEOM)) { const x = parseGeom(await p.read(e)); if (x.positions[1] > 1.6 && (!m || x.positions.length > m.positions.length)) m = x; } if (!m || m.positions.length > 9000) continue;
  const M = m, V = M.positions.length / 3; const b2 = (v: number) => (M.tags![v] >> 16) & 63; const P = (v: number) => [0, 1, 2].map((c) => M.positions[v * 3 + c]); const by = new Map<string, number[]>(); for (let v = 0; v < V; v++) if (M.positions[v * 3] > 0) { const k = `${M.uv1![v * 2].toFixed(5)},${M.uv1![v * 2 + 1].toFixed(5)}`; (by.get(k) ?? by.set(k, []).get(k)!).push(v); }
  const out: string[] = []; for (const vs of by.values()) { const s = [...new Map(vs.map((v) => [P(v).map((x) => x.toFixed(5)).join(), v])).values()].sort((a, b) => b2(b) - b2(a)); if (s.length < 2 || b2(s[0]) < 60) continue; const r = P(s[0]); const t = s.reduce((a, b) => (Math.hypot(...P(b).map((x, c) => x - r[c])) > Math.hypot(...P(a).map((x, c) => x - r[c])) ? b : a)); const d = P(t).map((x, c) => x - r[c]); const L = Math.hypot(...d); const pitch = (Math.atan2(d[1], Math.hypot(d[0], d[2])) * 180) / Math.PI; if (pitch > 0) continue;
    let bd = 1e9, bh = 0; for (let h = 0; h < N; h++) { const e = Math.hypot(H.positions[h * 3] - r[0], H.positions[h * 3 + 1] - r[1], H.positions[h * 3 + 2] - r[2]); if (e < bd) (bd = e), (bh = h); } out.push(`x${f1(r[0])} y${f1(r[1])} len ${f1(L)} pitch ${pitch.toFixed(0)} side ${((Math.atan2(d[0], d[2]) * 180) / Math.PI).toFixed(0)} tip${b2(t).toString(16)} pitch root to tip ${s.map((v) => ({ q: P(v), b: b2(v) })).sort((i, j) => Math.hypot(...i.q.map((x, c) => x - r[c])) - Math.hypot(...j.q.map((x, c) => x - r[c]))).map((v, i, l) => (i ? ((Math.atan2(v.q[1] - l[i - 1].q[1], Math.hypot(v.q[0] - l[i - 1].q[0], v.q[2] - l[i - 1].q[2])) * 180) / Math.PI).toFixed(0) : '')).join(' ')} head v${H.uvs[bh * 2 + 1].toFixed(4)} off ${f1(bd)}`); }
  if (out.length) console.log(`\n#${n} lower columns:\n  ${out.sort().join('\n  ')}`); }
