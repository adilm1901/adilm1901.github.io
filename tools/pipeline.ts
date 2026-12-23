// Runs the in-app rip pipeline (folders.ts → GameFiles → ripHead → toObj) against real folders.
import { promises as fs, openAsBlob } from 'node:fs';
import path from 'node:path';
import { checkGameFolder, gameSources, isUserFolder, modSources, saveFiles, type Folder } from '../src/ripper/folders';
import { GameFiles } from '../src/ripper/gameFiles';
import { fileSource } from '../src/ripper/dbpf';
import { buildSkin, ripHead } from '../src/ripper/rip';
import { toObj } from '../src/ripper/obj';
import { readSave, simName, isHuman } from '../src/ripper/save';

import { diskFolder } from './pipeline-folder';
const game = diskFolder('C:/Games/The Sims 4');
const user = diskFolder(process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4');
console.log('real game', await checkGameFolder(game));
console.log('placeholder', await checkGameFolder(diskFolder('C:/Program Files/EA Games/The Sims 4')));
console.log('docs as game', await checkGameFolder(user), 'user ok', await isUserFolder(user));
let t = Date.now();
const sources = [...(await gameSources(game)), ...(await modSources(user))];
console.log('sources', sources.length, 'first', sources[0].path, 'last game', sources.filter((s) => s.origin === 'game').at(-1)!.path, 'cc', sources.filter((s) => s.origin === 'cc').length);
const g = await GameFiles.load(sources);
console.log('indexed in', Date.now() - t, 'ms');
const saves = await saveFiles(user);
console.log('saves', saves.map((s) => s.name));
for (const sv of process.env.DUMP ? [] : saves) {
  const save = await readSave(fileSource(sv.file));
  const mine = save.sims.filter((s) => s.custom && isHuman(s) && s.age !== 1);
  console.log(sv.name, save.name, 'all', save.sims.length, 'mine', mine.map((s) => `${simName(s)} [${s.household}]`).join(', '));
  for (const [i, sim] of mine.entries()) {
    // SHARD=0/3: only every third Sim, so several runs can share the work.
    const [part, parts] = (process.env.SHARD ?? '0/1').split('/').map(Number);
    if (i % parts !== part) continue;
    try {
      const r = await ripHead(g, sim);
      console.log('   tone', sim.skinTone, 'shift', sim.skinToneShift.toFixed(4), 'group', (await import('../src/ripper/tones')).groupOf((await import('../src/ripper/formats')).parseTone((await g.read(0x0354796a, sim.skinTone))?.data ?? new Uint8Array(64)).tags));
      if (process.env.TIME) { const t0 = performance.now(); await buildSkin(g, sim.skinTone, 0.03, r.details, r.age, r.gender); console.log('   rebuild ms', Math.round(performance.now() - t0)); }
      if (process.env.LASHES) {
        const L = r.lashLine;
        const span = (pts: NonNullable<typeof L>['left']) => (pts.length ? `x ${pts[0].p[0].toFixed(3)}→${pts.at(-1)!.p[0].toFixed(3)} y ${Math.min(...pts.map((p) => p.p[1])).toFixed(3)}–${Math.max(...pts.map((p) => p.p[1])).toFixed(3)}` : 'none');
        // Widest gap between neighbouring lid samples: over ~2 mm means a jump off the lid.
        const gap = L ? Math.max(...[L.left, L.right].flatMap((pts) => pts.flatMap((p, k) => (k ? p.up!.map((u, h) => Math.hypot(...u.p.map((v, a) => v - pts[k - 1].up![h].p[a]))) : [])))) * 1000 : 0;
        console.log('   lashes', L ? `${L.gender} L ${span(L.left)} | R ${span(L.right)} | widest lid gap ${gap.toFixed(1)} mm` : 'NOT FOUND');
        continue;
      }
      console.log('   ok', simName(sim), r.meshes[0].positions.length / 3, 'verts', 'tone', r.report.skintone ? r.report.skintone.source : 'MISSING', `sculpts ${r.report.sculpts.applied}/${r.report.sculpts.total}`, `sliders ${r.report.sliders.applied}/${r.report.sliders.total}`, r.report.notes.join(' | '), '\n      credits:', r.report.credits.filter((c) => c.what !== 'Skintone').map((c) => `${c.what}=${c.source}`).join('; '));
    } catch (e) { console.log('   FAIL', simName(sim), (e as Error).message); }
  }
}
if (process.env.DUMP) {
  const { writePng } = await import('./png');
  let sim;
  for (const sv of saves) sim ??= (await readSave(fileSource(sv.file))).sims.find((s) => simName(s) === process.env.DUMP);
  if (!sim) throw new Error('no Sim called ' + process.env.DUMP);
  const r = await ripHead(g, sim);
  await fs.writeFile('public/local/test-sim.obj', toObj(r.meshes));
  await fs.writeFile('public/local/test-report.json', JSON.stringify(r.report));
  writePng('public/local/test-sim.png', r.skin!);
  if (r.brows) writePng('public/local/test-sim_brows.png', r.brows);
  if (r.lashLine) await fs.writeFile('public/local/test-sim_lashline.json', JSON.stringify(r.lashLine));
  for (const side of ['left', 'right'] as const) {
    const L = r.lashLine?.[side] ?? [];
    const f = (i: number) => L[i] ? L[i].p.map((x) => x.toFixed(3)).join(',') + ' n ' + L[i].n.map((x) => x.toFixed(2)).join(',') + ' bones ' + L[i].bones.map(([h, w]) => h.toString(16) + ':' + w.toFixed(2)).join(' ') : '-';
    console.log('lash', side, L.length, 'first', f(0), '| mid', f(24), '| last', f(L.length - 1));
  }
  console.log('brows', r.brows ? `${r.brows.width}x${r.brows.height}` : 'none');
  console.log('dumped', process.env.DUMP);
}
