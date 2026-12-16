/**
 * Read-only access to the user's Sims 4 folders from the browser.
 *
 * WHY the File System Access API: the game is ~17 GB across ~160 packages.
 * A directory handle lets us read just each package's index and the few
 * resources a Sim needs, straight from disk. Nothing is copied or uploaded,
 * and we only ever ask for read access.
 *
 * The handles are remembered (IndexedDB) so the user picks each folder once;
 * the browser still asks to re-confirm access in later sessions.
 */
import { fileSource } from './dbpf';
import type { Source } from './gameFiles';

export type FolderKind = 'game' | 'user';

/** A file inside a picked folder, with its path relative to that folder. */
export interface FolderFile {
  path: string;
  getFile(): Promise<File>;
}

export interface Folder {
  name: string;
  /** Lists files under `sub` (or everything), `depth` folders deep. */
  list(sub: string[], depth: number): Promise<FolderFile[]>;
  has(sub: string[]): Promise<boolean>;
  /** Names of the folders directly inside. */
  dirs(): Promise<string[]>;
}

// ---- File System Access API (Chrome/Edge) -----------------------------------------------
interface DirHandle {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<DirHandle | FileHandle>;
  getDirectoryHandle(name: string): Promise<DirHandle>;
  queryPermission?(o: { mode: 'read' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'read' }): Promise<PermissionState>;
}
interface FileHandle {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
}
type PickerWindow = Window & { showDirectoryPicker?: (o: { id?: string; mode?: 'read' }) => Promise<DirHandle> };

export const canPickFolders = (): boolean => typeof (window as PickerWindow).showDirectoryPicker === 'function';

function handleFolder(root: DirHandle): Folder {
  const dir = async (sub: string[]) => {
    let d = root;
    for (const part of sub) d = await d.getDirectoryHandle(part);
    return d;
  };
  return {
    name: root.name,
    async dirs() {
      const out: string[] = [];
      for await (const e of root.values()) if (e.kind === 'directory') out.push(e.name);
      return out;
    },
    async has(sub) {
      try {
        await dir(sub);
        return true;
      } catch {
        return false;
      }
    },
    async list(sub, depth) {
      const out: FolderFile[] = [];
      const walk = async (d: DirHandle, prefix: string, left: number) => {
        for await (const e of d.values()) {
          const path = prefix ? `${prefix}/${e.name}` : e.name;
          if (e.kind === 'file') out.push({ path, getFile: () => e.getFile() });
          else if (left > 0) await walk(e, path, left - 1);
        }
      };
      try {
        await walk(await dir(sub), sub.join('/'), depth);
      } catch {
        /* missing folder: empty */
      }
      return out;
    },
  };
}

// ---- <input webkitdirectory> fallback (Firefox/Safari) ---------------------------------
export function filesFolder(files: FileList): Folder {
  const all = [...files].map((f) => {
    const rel = (f as File & { webkitRelativePath: string }).webkitRelativePath;
    return { path: rel.split('/').slice(1).join('/'), file: f };
  });
  const name = (files[0] as File & { webkitRelativePath?: string })?.webkitRelativePath?.split('/')[0] ?? 'folder';
  return {
    name,
    async dirs() {
      return [...new Set(all.map((f) => f.path.split('/')).filter((p) => p.length > 1).map((p) => p[0]))];
    },
    async has(sub) {
      const p = sub.join('/') + '/';
      return all.some((f) => f.path.startsWith(p));
    },
    async list(sub, depth) {
      const p = sub.length ? sub.join('/') + '/' : '';
      return all
        .filter((f) => f.path.startsWith(p) && f.path.slice(p.length).split('/').length - 1 <= depth)
        .map((f) => ({ path: f.path, getFile: async () => f.file }));
    },
  };
}

// ---- Remembered handles -------------------------------------------------------------------
const DB = 'makeup-painter-folders';

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('handles');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function store(kind: FolderKind, h: DirHandle | undefined): Promise<void> {
  const d = await db();
  await new Promise<void>((resolve, reject) => {
    const tx = d.transaction('handles', 'readwrite');
    if (h) tx.objectStore('handles').put(h, kind);
    else tx.objectStore('handles').delete(kind);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  d.close();
}

async function load(kind: FolderKind): Promise<DirHandle | undefined> {
  try {
    const d = await db();
    const h = await new Promise<DirHandle | undefined>((resolve) => {
      const req = d.transaction('handles').objectStore('handles').get(kind);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    });
    d.close();
    return h;
  } catch {
    return undefined;
  }
}

/** A folder picked earlier. `ready` is false until the user re-grants access (needs a click). */
export async function rememberedFolder(kind: FolderKind): Promise<{ name: string; ready: boolean; reconnect: () => Promise<Folder | null> } | null> {
  const h = await load(kind);
  if (!h) return null;
  const state = (await h.queryPermission?.({ mode: 'read' })) ?? 'granted';
  return {
    name: h.name,
    ready: state === 'granted',
    reconnect: async () => {
      const s = state === 'granted' ? state : await h.requestPermission?.({ mode: 'read' });
      return s === 'granted' ? handleFolder(h) : null;
    },
  };
}

/** Ask the user to pick a folder (must be called from a click). */
export async function pickFolder(kind: FolderKind): Promise<Folder> {
  const h = await (window as PickerWindow).showDirectoryPicker!({ id: `ts4-${kind}`, mode: 'read' });
  await store(kind, h).catch(() => undefined);
  return handleFolder(h);
}

export async function forgetFolders(): Promise<void> {
  await store('game', undefined);
  await store('user', undefined);
}

// ---- What to read from each folder --------------------------------------------------------
const CLIENT = /(^|\/)Client(Full|Delta)Build\d+\.package$/i;
const PACK_DIR = /^(EP|GP|SP|FP)\d+$/;

/**
 * Checks the folder really holds the game. WHY more than "has Data\Client":
 * the EA app leaves placeholder installs (Data\Client full of
 * `…package_DiP_Staged` stubs) in Program Files when a game was moved or never
 * finished installing. Those pass a folder check but contain no game data.
 */
export async function checkGameFolder(f: Folder): Promise<{ ok: true; packs: number } | { ok: false; why: string }> {
  const client = await f.list(['Data', 'Client'], 0);
  const base = client.find((x) => /\/ClientFullBuild0\.package$/i.test(x.path));
  if (!base) {
    if (client.some((x) => /_DiP_Staged$/i.test(x.path)))
      return { ok: false, why: `“${f.name}” is an unfinished or moved install (only placeholder files). Pick the folder the game actually runs from. In the EA app: The Sims 4 → ⋯ → View properties shows it.` };
    return { ok: false, why: `“${f.name}” isn't the game folder (no Data\\Client\\ClientFullBuild0.package). Pick the folder that holds Data, EP01…` };
  }
  const magic = new Uint8Array(await (await base.getFile()).slice(0, 4).arrayBuffer());
  if (String.fromCharCode(...magic) !== 'DBPF') return { ok: false, why: `The game files in “${f.name}” look damaged or still downloading.` };
  const packs = new Set((await f.list([], 1)).map((x) => x.path.split('/')[0]).filter((d) => PACK_DIR.test(d)));
  return { ok: true, packs: packs.size };
}

export async function isUserFolder(f: Folder): Promise<boolean> {
  return f.has(['saves']);
}

/** The game's packages in the order it loads them: base, packs, then patches. */
export async function gameSources(game: Folder): Promise<Source[]> {
  const files = [
    ...(await game.list(['Data', 'Client'], 0)),
    ...(await game.list([], 1)).filter((f) => PACK_DIR.test(f.path.split('/')[0])),
    ...(await game.list(['Delta'], 2)),
  ].filter((f) => CLIENT.test(f.path));
  // Slider tuning (how strongly each slider applies) lives in the base Simulation packages.
  files.push(...(await game.list(['Data', 'Simulation'], 0)).filter((f) => /\/Simulation(Full|Delta)Build0\.package$/i.test(f.path)));
  const full = files.filter((f) => /Full/i.test(f.path) && !f.path.startsWith('Delta/'));
  const delta = files.filter((f) => !full.includes(f));
  return Promise.all(
    [...full, ...delta].map(async (f) => ({ source: fileSource(await f.getFile(), f.path), origin: 'game' as const, path: f.path })),
  );
}

/**
 * Every .package in Mods (the game reads 5 folders deep), plus set-aside CC
 * folders such as "Mods(Moved)" or "Mods_off".
 *
 * WHY the set-aside folders: people move CC out of Mods to troubleshoot or
 * update, but their Sims were made with it. Reading it lets the rip show the
 * Sim as created. It's read first so the real Mods folder still wins, and the
 * report names the exact file either way.
 */
export async function modSources(user: Folder): Promise<Source[]> {
  const aside = (await user.dirs()).filter((d) => /^mods.+/i.test(d)).sort();
  const files = [];
  for (const dir of [...aside, 'Mods']) files.push(...(await user.list([dir], 5)).filter((f) => f.path.toLowerCase().endsWith('.package')));
  return Promise.all(files.map(async (f) => ({ source: fileSource(await f.getFile(), f.path), origin: 'cc' as const, path: f.path })));
}

export async function saveFiles(user: Folder): Promise<{ name: string; file: File; modified: number }[]> {
  const files = (await user.list(['saves'], 0)).filter((f) => /\.save$/i.test(f.path));
  const out = await Promise.all(
    files.map(async (f) => {
      const file = await f.getFile();
      return { name: f.path.split('/').pop()!, file, modified: file.lastModified };
    }),
  );
  return out.sort((a, b) => b.modified - a.modified);
}
