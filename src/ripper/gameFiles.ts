/**
 * One lookup table over every package the game would load: base game, packs,
 * patches ("Delta") and the Mods folder.
 *
 * WHY a single map: the game itself resolves a resource by (type, instance)
 * across all its packages, with later sources overriding earlier ones. Doing
 * the same here means custom content (a CC skintone, a CC head) is found
 * exactly the way the game finds it, and we can tell the user where it came
 * from.
 */
import { hex32 } from './bytes';
import { Package, type ByteSource, type Entry } from './dbpf';

export const T = {
  CASP: 0x034aeecb,
  GEOM: 0x015a1849,
  TONE: 0x0354796a,
  SMOD: 0xc5f6763e,
  SCULPT: 0x9d1ab874,
  BGEO: 0x067caa11,
  BOND: 0x0355e0a6,
  DMAP: 0xdb43e069,
  RIG: 0x8eaf13de,
  DST: 0x00b2d882,
  RLE2: 0x3453cf95,
  RLES: 0xba856c78,
  LRLE: 0x2bc04edf,
  DDS_RAW: 0xb6c8b6a0,
} as const;

const WANTED = new Set<number>([...Object.values(T), 0x62e94d38 /* combined tuning */]);

export type Origin = 'game' | 'cc';

export interface Found {
  pkg: Package;
  entry: Entry;
  origin: Origin;
}

export interface Source {
  source: ByteSource;
  origin: Origin;
  /** Display path, e.g. "EP01/ClientFullBuild0.package" or "Mods/Skins/x.package". */
  path: string;
}

const key = (type: number, instance: string) => hex32(type) + instance;
const gkey = (type: number, group: number, instance: string) => hex32(type) + hex32(group) + instance;

export class GameFiles {
  private readonly map = new Map<string, Found>();
  /** Same resources keyed with their group too: a part's LOD meshes share an instance and differ by group. */
  private readonly gmap = new Map<string, Found>();
  readonly packages: { pkg: Package; origin: Origin; path: string }[] = [];
  readonly failed: string[] = [];

  /**
   * Index packages in load order: later ones override earlier ones, as in the
   * game (base → packs → patches → Mods).
   */
  static async load(sources: Source[], onProgress?: (done: number, total: number) => void): Promise<GameFiles> {
    const g = new GameFiles();
    let done = 0;
    // Read indexes in parallel (I/O bound), then insert in order.
    const pkgs = await Promise.all(
      sources.map(async (s) => {
        try {
          return await Package.open(s.source, WANTED);
        } catch {
          g.failed.push(s.path);
          return null;
        } finally {
          onProgress?.(++done, sources.length);
        }
      }),
    );
    sources.forEach((s, i) => {
      const pkg = pkgs[i];
      if (!pkg) return;
      g.packages.push({ pkg, origin: s.origin, path: s.path });
      for (const entry of pkg.entries) {
        const f = { pkg, entry, origin: s.origin };
        g.map.set(key(entry.type, entry.instance), f);
        g.gmap.set(gkey(entry.type, entry.group, entry.instance), f);
      }
    });
    return g;
  }

  /** Every resource of a type, in load order (for data merged across packages, like tuning). */
  all(type: number): Found[] {
    const out: Found[] = [];
    for (const p of this.packages) for (const entry of p.pkg.entries) if (entry.type === type) out.push({ pkg: p.pkg, entry, origin: p.origin });
    return out;
  }

  /** Find by type + instance; pass `group` when the link specifies one (exact match first). */
  find(type: number, instance: string, group?: number): Found | undefined {
    return (group !== undefined ? this.gmap.get(gkey(type, group, instance)) : undefined) ?? this.map.get(key(type, instance));
  }

  async read(type: number, instance: string, group?: number): Promise<(Found & { data: Uint8Array }) | undefined> {
    const f = this.find(type, instance, group);
    if (!f) return undefined;
    return { ...f, data: await f.pkg.read(f.entry) };
  }

  /** Where a resource came from, for display ("Base game" or the CC file). */
  describe(f: Found): string {
    if (f.origin === 'game') return 'Base game / packs';
    const p = this.packages.find((x) => x.pkg === f.pkg);
    return `CC: ${p?.path ?? f.pkg.name}`;
  }

  get ccCount(): number {
    return this.packages.filter((p) => p.origin === 'cc').length;
  }
}
