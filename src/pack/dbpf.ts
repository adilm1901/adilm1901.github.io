/**
 * .package writer (DBPF 2.1), the container every Sims 4 mod ships in.
 *
 *   header (96 bytes) | resource data… | index
 *
 * Header: "DBPF", major 2, minor 1, resource count at 36, index size at 44,
 * index format version 3 at 60, index position (u64) at 64.
 * Index: a flags word (0 = every field written per entry), then per resource
 * type, group, instance (high, low), position, stored size with the top bit
 * set (= "compression field follows"), unpacked size, compression (0x5A42 =
 * zlib) and a "committed" word (1).
 *
 * zlib: CompressionStream('deflate') produces exactly the zlib stream format
 * the game reads, in browsers and in Node.
 */
import { Writer } from './writer';

export interface Resource {
  type: number;
  group: number;
  /** 16 hex digits. */
  instance: string;
  data: Uint8Array;
}

async function zlib(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function writePackage(resources: Resource[]): Promise<Uint8Array> {
  const packed = await Promise.all(resources.map((r) => zlib(r.data)));
  const w = new Writer();
  for (let i = 0; i < 96; i++) w.u8(0);
  const positions: number[] = [];
  for (const p of packed) {
    positions.push(w.pos);
    w.bytes(p);
  }
  const indexPos = w.pos;
  w.u32(0); // index flags: nothing shared
  resources.forEach((r, i) => {
    w.u32(r.type);
    w.u32(r.group);
    const h = r.instance.padStart(16, '0');
    w.u32(parseInt(h.slice(0, 8), 16));
    w.u32(parseInt(h.slice(8), 16));
    w.u32(positions[i]);
    w.u32((packed[i].length | 0x80000000) >>> 0);
    w.u32(r.data.length);
    w.u16(0x5a42);
    w.u16(1);
  });
  const indexSize = w.pos - indexPos;
  const out = w.result();
  const h = new DataView(out.buffer);
  out.set([0x44, 0x42, 0x50, 0x46]); // "DBPF"
  h.setUint32(4, 2, true);
  h.setUint32(8, 1, true);
  h.setUint32(36, resources.length, true);
  h.setUint32(44, indexSize, true);
  h.setUint32(60, 3, true);
  h.setUint32(64, indexPos, true);
  return out;
}
