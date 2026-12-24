// Model of how the game shapes accessories: blend shapes borrowed from the NEAREST head point, scaled by tag byte 2 (/3f).
// Applies it to lash packages on real Sims and dumps geometry to draw (tools/lashDraw.py): "near" = nearest point x tag byte, "uv" = head point at
// the vertex's uv1 x tag byte, "none" = the whole lash moves with its uv1 spot (perfect shape). Args: out folder, packages. SHARD=i/n. No Sim names.
import { writeFileSync } from 'node:fs';
import { gameSources, modSources, saveFiles } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { fileSource, Package } from '../src/ripper/dbpf';
import { fnv64 } from '../src/ripper/bytes';
import { parseBgeo, parseBond, parseCasp, parseDmap, parseGeom, parseRig, parseSculpt, parseSmod, caspMeshes, type Geom } from '../src/ripper/formats';
import { applyBgeo, applyBond, applyDmap, Skeleton } from '../src/ripper/morph';
import { COMBINED_TUNING, parseModifierTuning, tuningFor } from '../src/ripper/tuning';
import { isHuman, readSave, FEMALE } from '../src/ripper/save';
import { diskFolder } from './pipeline-folder';
import { nodeSource } from './nodeSource';
const [out, ...geoFiles] = process.argv.slice(2); // each file: JSON from lashAnatomy.ts, or a .package
const user = diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4');
const g = await GameFiles.load([...(await gameSources(diskFolder('C:/Games/The Sims 4'))), ...(await modSources(user))]);
const lashes: { name: string; lash: Geom }[] = [];
for (const f of geoFiles) {
  const lp = await Package.open(await nodeSource(f)); let best: Geom | null = null;
  for (const e of lp.entries.filter((e) => e.type === T.GEOM)) { const x = parseGeom(await lp.read(e)); if (!best || x.positions.length > best.positions.length) best = x; }
  lashes.push({ name: `m${lashes.length}`, lash: best! });
}
const sk = new Skeleton(parseRig((await g.read(T.RIG, fnv64('auRig')))!.data));
const tun = parseModifierTuning(await Promise.all(g.all(COMBINED_TUNING).filter((f) => f.origin === 'game').map((f) => f.pkg.read(f.entry))));
const clone = (x: Geom): Geom => ({ ...x, positions: new Float32Array(x.positions), normals: new Float32Array(x.normals) });
const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number); let i = -1;
for (const sv of await saveFiles(user)) for (const sim of (await readSave(fileSource(sv.file))).sims.filter((s) => s.custom && isHuman(s) && s.age >= 8 && s.age < 0x80)) {
  if (++i % parts !== part || sim.gender !== FEMALE) continue;
  const hp = sim.outfits[0]?.parts.find((p) => p.bodyType === 3); const f = hp && (await g.read(T.CASP, hp.id)); if (!f) continue;
  let head: Geom | null = null;
  for (const k of caspMeshes(parseCasp(f.data))) { const m = await g.read(T.GEOM, k.instance, k.group); if (m) { const x = parseGeom(m.data); if (x.shader === 0x548394b9) head ??= x; } }
  if (!head) continue;
  const rest = new Float32Array(head.positions), H = rest.length / 3, tu = tuningFor(tun, sim.age, sim.gender);
  const bg = new Float32Array(rest.length); const dm: { m: NonNullable<ReturnType<typeof parseDmap>>; w: number }[] = [], bondS: { a: ReturnType<typeof parseBond>; w: number }[] = [];
  const use = async (s: { bgeo?: any; bond?: any; dmapShape?: any }, w: number) => {
    if (s.dmapShape) { const d = await g.read(T.DMAP, s.dmapShape.instance, s.dmapShape.group); const m = d && parseDmap(d.data); if (m) { applyDmap(head!, m, w, rest); dm.push({ m, w }); } }
    if (s.bgeo) { const d = await g.read(T.BGEO, s.bgeo.instance, s.bgeo.group); if (d) { const b0 = new Float32Array(head!.positions); applyBgeo(head!, parseBgeo(d.data), w); for (let k = 0; k < bg.length; k++) bg[k] += head!.positions[k] - b0[k]; } }
    if (s.bond) { const d = await g.read(T.BOND, s.bond.instance, s.bond.group); if (d) bondS.push({ a: parseBond(d.data), w }); }
  };
  for (const id of sim.sculpts) { const d = await g.read(T.SCULPT, id); if (d) await use(parseSculpt(d.data), 1); }
  for (const m of sim.faceModifiers) { const d = await g.read(T.SMOD, m.key); if (d) await use(parseSmod(d.data), m.amount * (tu?.scales.get(m.key) ?? 1)); }
  for (const b of bondS) applyBond(head, sk, b.a, b.w);
  for (const { name, lash } of lashes) {
    const n = lash.positions.length / 3; const M = { near: clone(lash), uv: clone(lash), none: clone(lash) };
    for (let v = 0; v < n; v++) {
      let b = 1e9, c = 1e9, near = 0, byUv = 0;
      for (let h = 0; h < H; h++) { const d = Math.hypot(rest[h * 3] - lash.positions[v * 3], rest[h * 3 + 1] - lash.positions[v * 3 + 1], rest[h * 3 + 2] - lash.positions[v * 3 + 2]); if (d < b) (b = d), (near = h); const e = Math.hypot(head.uv1![h * 2] - lash.uv1![v * 2], head.uv1![h * 2 + 1] - lash.uv1![v * 2 + 1]); if (e < c) (c = e), (byUv = h); }
      const k = Math.min(1, (((lash.tags![v] >> 16) & 255) & 63) / 63);
      for (let a = 0; a < 3; a++) { M.near.positions[v * 3 + a] += bg[near * 3 + a] * k; M.uv.positions[v * 3 + a] += bg[byUv * 3 + a] * k; M.none.positions[v * 3 + a] += bg[byUv * 3 + a]; }
    }
    for (const x of Object.values(M)) { for (const d of dm) applyDmap(x, d.m, d.w, lash.positions); for (const b of bondS) applyBond(x, sk, b.a, b.w); }
    writeFileSync(`${out}/${name}_sim${i}.json`, JSON.stringify({ head: [...head.positions], hi: [...head.indices], near: [...M.near.positions], uv: [...M.uv.positions], none: [...M.none.positions], li: [...lash.indices], lrest: [...lash.positions], uv0: [...lash.uvs], uv1: [...lash.uv1!], b2: [...lash.tags!].map((t) => (t >> 16) & 63), rest: [...rest], bg: [...bg] }));
  }
}
