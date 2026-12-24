// Do exported lashes land on the lash line once the game shapes them? Morphs our mesh points and real CC lashes the
// way the game morphs any accessory (displacement maps by uv1 + bone poses; no vertex ids, so no blend shapes) and
// compares with the Sim's own morphed lash line. Prints numbers only, no Sim names. SHARD=i/n shares the work.
import { readdirSync } from 'node:fs';
import { gameSources, modSources, saveFiles } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { fileSource, Package } from '../src/ripper/dbpf';
import { fnv64 } from '../src/ripper/bytes';
import { parseBgeo, parseBond, parseCasp, parseDmap, parseGeom, parseRig, parseSculpt, parseSmod, caspMeshes, type Geom } from '../src/ripper/formats';
import { applyBgeo, applyBond, applyDmap, Skeleton } from '../src/ripper/morph';
import { COMBINED_TUNING, parseModifierTuning, tuningFor } from '../src/ripper/tuning';
import { findLashLine, type LashPoint } from '../src/ripper/lashLine';
import { isHuman, readSave, FEMALE } from '../src/ripper/save';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const userDir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4';
const user = diskFolder(userDir);
const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(user))]);
const sk = new Skeleton(parseRig((await g.read(T.RIG, fnv64('auRig')))!.data));
const tuningAll = parseModifierTuning(await Promise.all(g.all(COMBINED_TUNING).filter((f) => f.origin === 'game').map((f) => f.pkg.read(f.entry))));
const bn = new Map(sk.bones.map((b) => [b.hash >>> 0, b.name]));
const mm = (x: number) => (x * 1000).toFixed(2);
const lineGeom = (pts: LashPoint[]): Geom => {
  const bones: number[] = [], n = pts.length;
  const boneIdx = new Uint8Array(n * 4), boneWeight = new Float32Array(n * 4);
  pts.forEach((p, v) => p.bones.forEach(([h, w], k) => { let b = bones.indexOf(h); if (b < 0) b = bones.push(h) - 1; boneIdx[v * 4 + k] = b; boneWeight[v * 4 + k] = w; }));
  return { positions: new Float32Array(pts.flatMap((p) => p.rest)), normals: new Float32Array(n * 3), uvs: new Float32Array(n * 2), uv1: new Float32Array(pts.flatMap((p) => p.uv1)), tags: new Uint32Array(pts.map((p) => p.tag)), stitchUv1: new Map(), boneHashes: bones, boneIdx, boneWeight, indices: new Uint32Array(0) } as unknown as Geom;
};
// CC lash meshes: the biggest GEOM of each package named like lashes
const cc: { name: string; geom: Geom }[] = [];
for (const f of readdirSync(userDir + '/Mods').filter((f) => /lash/i.test(f) && f.endsWith('.package') && !/filler|test-lashes/i.test(f)).slice(0, 8)) {
  const p = await Package.open(await nodeSource(`${userDir}/Mods/${f}`));
  let best: Geom | null = null;
  for (const e of p.entries.filter((e) => e.type === 0x015a1849)) { const x = parseGeom(await p.read(e)); if (!best || x.positions.length > best.positions.length) best = x; }
  if (best) cc.push({ name: `cc${cc.length}`, geom: best });
}
const clone = (x: Geom): Geom => ({ ...x, positions: new Float32Array(x.positions), normals: new Float32Array(x.normals) });
const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number);
let i = -1;
for (const sv of await saveFiles(user)) for (const sim of (await readSave(fileSource(sv.file))).sims.filter((s) => s.custom && isHuman(s) && s.age >= 8 && s.age < 0x80)) {
  if (++i % parts !== part) continue;
  const headPart = sim.outfits[0]?.parts.find((p) => p.bodyType === 3);
  const f = headPart && (await g.read(T.CASP, headPart.id));
  if (!f) continue;
  let head: Geom | null = null;
  for (const k of caspMeshes(parseCasp(f.data))) { const m = await g.read(T.GEOM, k.instance, k.group); if (m) { const x = parseGeom(m.data); if (x.shader === 0x548394b9 && !head) head = x; } }
  if (!head) continue;
  const rest = new Float32Array(head.positions);
  const before = findLashLine([{ geom: head, rest, normals: head.normals }])!;
  const ours = { left: lineGeom(before.left), right: lineGeom(before.right) };
  const others = cc.map((c) => ({ ...c, geom: clone(c.geom) }));
  const all: Geom[] = [head, ours.left, ours.right, ...others.map((o) => o.geom)];
  const rests = all.map((x) => new Float32Array(x.positions));
  const headNoBgeo = clone(head); all.push(headNoBgeo); rests.push(rest);
  const tuning = tuningFor(tuningAll, sim.age, sim.gender);
  const bonds: { a: ReturnType<typeof parseBond>; w: number }[] = [];
  let nD = 0, nB = 0, moved = 0;
  const use = async (s: { bgeo?: any; bond?: any; dmapShape?: any }, w: number) => {
    if (s.dmapShape) { const d = await g.read(T.DMAP, s.dmapShape.instance, s.dmapShape.group); const m = d && parseDmap(d.data); if (m) (nD++, all.forEach((x, k) => applyDmap(x, m, w, rests[k]))); }
    if (s.bgeo) { const d = await g.read(T.BGEO, s.bgeo.instance, s.bgeo.group); if (d) { nB++; if (applyBgeo(head!, parseBgeo(d.data), w) > 0) moved++; } }
    if (s.bond) { const d = await g.read(T.BOND, s.bond.instance, s.bond.group); if (d) bonds.push({ a: parseBond(d.data), w }); }
  };
  for (const id of sim.sculpts) { const d = await g.read(T.SCULPT, id); if (d) await use(parseSculpt(d.data), 1); }
  for (const m of sim.faceModifiers) { const d = await g.read(T.SMOD, m.key); if (d) await use(parseSmod(d.data), m.amount * (tuning?.scales.get(m.key) ?? 1)); }
  for (const b of bonds) for (const x of all) applyBond(x, sk, b.a, b.w);
  const after = findLashLine([{ geom: head, rest, normals: head.normals }])!;
  const plain = findLashLine([{ geom: headNoBgeo, rest, normals: head.normals }])!; // same head without blend shapes
  const mid = (l: typeof after) => l.left[24].p.map(mm).join(',');
  console.log(`HEAD verts ${rest.length / 3} vertexIds ${head.vertexIds ? new Set(head.vertexIds).size : 'NONE'} stitches ${head.stitchUv1.size} blend shapes that moved vertices ${moved} | left mid: rest ${before.left[24].rest.map(mm)} full ${mid(after)} without blend shapes ${mid(plain)} our lash point ${[...ours.left.positions.subarray(72, 75)].map(mm)}`);
  console.log(`\nSim ${i} ${sim.gender === FEMALE ? 'f' : 'm'} age ${sim.age}: ${nD} dmaps ${nB} blend shapes ${bonds.length} bone poses`);
  // resampling shifts samples along the line, so measure against the same vertices: nearest point on the after-line
  const nearest = (pts: LashPoint[], key: 'p' | 'rest', q: number[]) => { let b = [1e9, 0, 0, 0]; for (const p of pts) { const d = [q[0] - p[key][0], q[1] - p[key][1], q[2] - p[key][2]]; const l = Math.hypot(...d); if (l < b[0]) b = [l, ...d]; } return b; };
  for (const s of ['left', 'right'] as const) {
    const o = [0, 12, 24, 36, 47].map((k) => { const d = nearest(after[s], 'p', [...ours[s].positions.subarray(k * 3, k * 3 + 3)]); return `y${mm(d[2])} z${mm(d[3])}`; });
    const mv = before[s][24], pv = ours[s].positions;
    console.log(` ours ${s}: miss at 5 spots: ${o.join(' | ')}; lid moved y ${mm(pv[73] - mv.rest[1])}`);
  }
  if (i === part || process.env.VERBOSE) for (const s of ['left'] as const) for (const k of [0, 12, 24, 36, 47]) { const p = before[s][k]; console.log(`  rest ${p.rest.map((x) => mm(x))} uv1 ${p.uv1.map((x) => x.toFixed(4))} tag ${p.tag.toString(16)} bones ${p.bones.map(([h, w]) => bn.get(h) + ':' + w.toFixed(2)).join(' ')}`); }
  // CC lashes: each lash's vertices close to the line at rest = roots. Offset from line at rest and after morphing.
  others.forEach((c) => {
    const r = cc.find((x) => x.name === c.name)!.geom;
    const rows: string[] = [];
    for (const s of ['left', 'right'] as const) for (const k of [12, 24, 36]) {
      const L = before[s][k].rest;
      let root = -1, bz = 1e9; // rearmost vertex in a 1.5 mm column = root
      for (let v = 0; v < r.positions.length / 3; v++) { const dx = Math.abs(r.positions[v * 3] - L[0]); const dy = Math.abs(r.positions[v * 3 + 1] - L[1]); if (dx < 0.0015 && dy < 0.008 && r.positions[v * 3 + 2] < bz) (bz = r.positions[v * 3 + 2]), (root = v); }
      if (root < 0) { rows.push('-'); continue; }
      const a = nearest(before[s], 'rest', [...r.positions.subarray(root * 3, root * 3 + 3)]);
      const b = nearest(after[s], 'p', [...c.geom.positions.subarray(root * 3, root * 3 + 3)]);
      const w = [0, 1, 2, 3].filter((j) => r.boneWeight![root * 4 + j] > 0).map((j) => bn.get(r.boneHashes[r.boneIdx![root * 4 + j]] >>> 0) + ':' + r.boneWeight![root * 4 + j].toFixed(2)).join(' ');
      rows.push(`${s[0]}${k} rest y${mm(a[2])} z${mm(a[3])} → y${mm(b[2])} z${mm(b[3])}` + (i === part ? ` uv1 ${r.uv1 ? [r.uv1[root * 2].toFixed(4), r.uv1[root * 2 + 1].toFixed(4)] : 'none'} tag ${r.tags?.[root]?.toString(16)} ${w}\n    ` : ''));
    }
    console.log(` ${c.name} (${r.positions.length / 3} v): ${rows.join(' | ')}`);
  });
}
