import { promises as fs, openAsBlob } from 'node:fs';
import path from 'node:path';
import type { Folder } from '../src/ripper/folders';

export function diskFolder(root: string): Folder {
  const abs = (sub: string[]) => path.join(root, ...sub);
  return {
    name: path.basename(root),
    dirs: async () => (await fs.readdir(root, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name),
    has: async (sub) => fs.stat(abs(sub)).then((s) => s.isDirectory(), () => false),
    async list(sub, depth) {
      const out: { path: string; getFile: () => Promise<File> }[] = [];
      const walk = async (dir: string, rel: string, left: number) => {
        for (const e of await fs.readdir(dir, { withFileTypes: true }).catch(() => [])) {
          const p = rel ? `${rel}/${e.name}` : e.name;
          if (e.isFile()) out.push({ path: p, getFile: async () => new File([await openAsBlob(path.join(dir, e.name))], e.name) });
          else if (e.isDirectory() && left > 0) await walk(path.join(dir, e.name), p, left - 1);
        }
      };
      await walk(abs(sub), sub.join('/'), depth);
      return out;
    },
  };
}
