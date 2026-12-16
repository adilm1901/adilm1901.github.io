/**
 * Remembers the "starting head": the model the painter opens with.
 *
 * WHY store it in the browser (IndexedDB) instead of shipping it: the base
 * Sims 4 head is EA's asset. It can't be bundled with the app, but a user can
 * load it once from their own Sims 4 Studio / SimRipper export, and from then
 * on it loads automatically. IndexedDB (not localStorage) because meshes are
 * megabytes of binary data.
 */

export interface StoredFile {
  name: string;
  type: string;
  data: ArrayBuffer;
}

export interface StartingHead {
  files: StoredFile[];
  /** Names of parts the user hid (e.g. hair). */
  hidden: string[];
  /** Name of the part framed as the head, if chosen. */
  focus: string | null;
  flipped: boolean;
}

const DB = 'makeup-painter';
const STORE = 'models';
const KEY = 'starting-head';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise<T>((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  }).finally(() => db.close());
}

export async function saveStartingHead(head: StartingHead): Promise<void> {
  await run('readwrite', (s) => s.put(head, KEY));
}

export async function loadStartingHead(): Promise<StartingHead | undefined> {
  try {
    return await run<StartingHead | undefined>('readonly', (s) => s.get(KEY));
  } catch {
    return undefined; // private mode / storage blocked: just use the placeholder
  }
}

export async function clearStartingHead(): Promise<void> {
  await run('readwrite', (s) => s.delete(KEY));
}

export async function toStored(files: File[]): Promise<StoredFile[]> {
  return Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, data: await f.arrayBuffer() })));
}

export function fromStored(files: StoredFile[]): File[] {
  return files.map((f) => new File([f.data], f.name, { type: f.type }));
}

/**
 * Developer fallback: a base head dropped into `public/local/` (git-ignored,
 * so EA's mesh never ends up in the repo). Tried only when nothing is saved,
 * and only by the dev server: the build leaves that folder out.
 */
const LOCAL_CANDIDATES = ['base-head.obj', 'base-head.dae', 'base-head.glb', 'base-head.png'];

export async function loadLocalBaseHead(): Promise<File[]> {
  const found: File[] = [];
  if (!import.meta.env.DEV) return found;
  for (const name of LOCAL_CANDIDATES) {
    try {
      const res = await fetch(`${import.meta.env.BASE_URL}local/${name}`);
      // Dev servers may answer a missing file with the HTML page, so check the type too.
      if (!res.ok || (res.headers.get('content-type') ?? '').includes('text/html')) continue;
      const blob = await res.blob();
      found.push(new File([blob], name, { type: name.endsWith('.png') ? 'image/png' : blob.type }));
    } catch {
      /* not there */
    }
  }
  return found.some((f) => !f.type.startsWith('image/')) ? found : [];
}
