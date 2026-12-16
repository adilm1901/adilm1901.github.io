// Builds the ordered package list the game loads (base -> packs -> patches -> Mods) from disk.
import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Source } from '../src/ripper/gameFiles';
import { nodeSource } from './nodeSource';

const CLIENT = /^Client(Full|Delta)Build\d+\.package$/i;
export async function gameSources(game: string, mods?: string): Promise<Source[]> {
  const full: string[] = [], delta: string[] = [], cc: string[] = [];
  const add = (p: string, name: string) => (/Delta/i.test(name) ? delta : full).push(p);
  for (const f of await readdir(join(game, 'Data/Client'))) if (CLIENT.test(f)) add(join(game, 'Data/Client', f), f);
  for (const f of await readdir(join(game, 'Data/Simulation'))) if (/^Simulation(Full|Delta)Build0\.package$/i.test(f)) add(join(game, 'Data/Simulation', f), f);
  for (const e of await readdir(game, { withFileTypes: true }))
    if (e.isDirectory() && /^(EP|GP|SP|FP)\d+$/.test(e.name))
      for (const f of await readdir(join(game, e.name))) if (CLIENT.test(f)) add(join(game, e.name, f), f);
  for (const e of await readdir(join(game, 'Delta'), { withFileTypes: true }).catch(() => []))
    if (e.isDirectory()) for (const f of await readdir(join(game, 'Delta', e.name))) if (CLIENT.test(f)) delta.push(join(game, 'Delta', e.name, f));
  if (mods) {
    const walk = async (d: string, depth: number) => {
      for (const e of await readdir(d, { withFileTypes: true })) {
        const p = join(d, e.name);
        if (e.isDirectory() && depth < 5) await walk(p, depth + 1);
        else if (e.name.toLowerCase().endsWith('.package')) cc.push(p);
      }
    };
    await walk(mods, 0);
  }
  const mk = async (p: string, origin: 'game' | 'cc', root: string) => ({ source: await nodeSource(p), origin, path: relative(root, p).replace(/\\/g, '/') });
  return Promise.all([
    ...full.map((p) => mk(p, 'game', game)), ...delta.map((p) => mk(p, 'game', game)),
    ...cc.map((p) => mk(p, 'cc', join(mods!, '..'))),
  ]);
}
