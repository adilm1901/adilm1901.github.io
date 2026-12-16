/**
 * DBPF 2.1 package reader (the .package / .save container format).
 *
 * A package is: a 96-byte header, the resource bodies, and an index that says
 * where each resource (type, group, instance) lives and how it's compressed.
 *
 * WHY read lazily through a ByteSource: the game's packages total ~17 GB. We
 * only ever read each package's index (a few MB) and then the handful of
 * resources a Sim actually needs, never whole files. In the browser a
 * ByteSource is a File (File.slice is free until read); in Node tests it's a
 * file handle.
 */
import { hex64, type Key } from './bytes';

export interface ByteSource {
  readonly name: string;
  readonly size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export function fileSource(file: File, name = file.name): ByteSource {
  return {
    name,
    size: file.size,
    read: async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
  };
}

export interface Entry extends Key {
  offset: number;
  /** Bytes stored in the file. */
  fileSize: number;
  /** Bytes once decompressed. */
  memSize: number;
  compression: number;
}

const COMPRESSION_NONE = 0x0000;
const COMPRESSION_ZLIB = 0x5a42;
const COMPRESSION_REFPACK = 0xffff;
const COMPRESSION_DELETED = 0xffe0;

export class Package {
  readonly source: ByteSource;
  readonly entries: Entry[];

  private constructor(source: ByteSource, entries: Entry[]) {
    this.source = source;
    this.entries = entries;
  }

  get name(): string {
    return this.source.name;
  }

  /** Read just the header + index. `want` (optional) filters by resource type to save memory. */
  static async open(source: ByteSource, want?: Set<number>): Promise<Package> {
    const header = new DataView((await source.read(0, 96)).buffer);
    const magic = String.fromCharCode(header.getUint8(0), header.getUint8(1), header.getUint8(2), header.getUint8(3));
    if (magic !== 'DBPF') throw new Error(`${source.name} is not a Sims 4 package (no DBPF header)`);
    const count = header.getUint32(36, true);
    const indexSize = header.getUint32(44, true);
    // Newer packages store the index position at 64; older ones at 40.
    const indexPos = header.getUint32(64, true) || header.getUint32(40, true);
    if (count === 0) return new Package(source, []);

    const idx = new DataView((await source.read(indexPos, indexSize)).buffer);
    let p = 0;
    const flags = idx.getUint32(p, true);
    p += 4;
    // Fields shared by every entry are written once, up front.
    const constType = flags & 1 ? idx.getUint32((p += 4) - 4, true) : 0;
    const constGroup = flags & 2 ? idx.getUint32((p += 4) - 4, true) : 0;
    const constInstHi = flags & 4 ? idx.getUint32((p += 4) - 4, true) : 0;

    const entries: Entry[] = [];
    for (let i = 0; i < count; i++) {
      const type = flags & 1 ? constType : idx.getUint32((p += 4) - 4, true);
      const group = flags & 2 ? constGroup : idx.getUint32((p += 4) - 4, true);
      const instHi = flags & 4 ? constInstHi : idx.getUint32((p += 4) - 4, true);
      const instLo = idx.getUint32(p, true);
      const offset = idx.getUint32(p + 4, true);
      const rawSize = idx.getUint32(p + 8, true);
      const memSize = idx.getUint32(p + 12, true);
      p += 16;
      let compression = COMPRESSION_NONE;
      if (rawSize & 0x80000000) {
        compression = idx.getUint16(p, true);
        p += 4; // compression u16 + "committed" u16
      }
      if (compression === COMPRESSION_DELETED) continue;
      if (want && !want.has(type >>> 0)) continue;
      entries.push({
        type: type >>> 0,
        group: group >>> 0,
        instance: hex64(instHi, instLo),
        offset,
        fileSize: rawSize & 0x7fffffff,
        memSize,
        compression,
      });
    }
    return new Package(source, entries);
  }

  find(type: number, instance?: string): Entry | undefined {
    return this.entries.find((e) => e.type === type && (instance === undefined || e.instance === instance));
  }

  async read(entry: Entry): Promise<Uint8Array> {
    const raw = await this.source.read(entry.offset, entry.fileSize);
    switch (entry.compression) {
      case COMPRESSION_NONE:
        return raw;
      case COMPRESSION_ZLIB:
        return inflate(raw);
      case COMPRESSION_REFPACK:
        return refpack(raw);
      default:
        throw new Error(`Unsupported compression 0x${entry.compression.toString(16)} in ${this.name}`);
    }
  }
}

/** zlib (RFC 1950) via the platform's built-in decompressor. */
async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * EA "RefPack" (QFS) LZ decompression, used by some older/internal resources.
 * Each control byte says: copy N literal bytes, then copy M bytes from
 * `offset` back in the output.
 */
export function refpack(src: Uint8Array): Uint8Array {
  let p = 0;
  const flags = src[p++];
  if (src[p++] !== 0xfb) throw new Error('Bad RefPack header');
  const sizeBytes = flags & 0x80 ? 4 : 3;
  let size = 0;
  for (let i = 0; i < sizeBytes; i++) size = size * 256 + src[p++];
  const out = new Uint8Array(size);
  let o = 0;
  const literal = (n: number) => {
    out.set(src.subarray(p, p + n), o);
    p += n;
    o += n;
  };
  const copy = (offset: number, n: number) => {
    for (let i = 0; i < n; i++, o++) out[o] = out[o - offset];
  };
  while (p < src.length && o < size) {
    const b0 = src[p++];
    if (b0 < 0x80) {
      const b1 = src[p++];
      literal(b0 & 3);
      copy(((b0 & 0x60) << 3) + b1 + 1, ((b0 & 0x1c) >> 2) + 3);
    } else if (b0 < 0xc0) {
      const b1 = src[p++];
      const b2 = src[p++];
      literal((b1 >> 6) & 3);
      copy(((b1 & 0x3f) << 8) + b2 + 1, (b0 & 0x3f) + 4);
    } else if (b0 < 0xe0) {
      const b1 = src[p++];
      const b2 = src[p++];
      const b3 = src[p++];
      literal(b0 & 3);
      copy(((b0 & 0x10) << 12) + (b1 << 8) + b2 + 1, ((b0 & 0x0c) << 6) + b3 + 5);
    } else if (b0 < 0xfc) {
      literal(((b0 & 0x1f) << 2) + 4);
    } else {
      literal(b0 & 3);
      break;
    }
  }
  return out;
}
