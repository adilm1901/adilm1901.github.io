/**
 * Minimal schema-less protobuf decoder.
 *
 * WHY not a protobuf library: a save holds one huge SaveGameData message and
 * we need maybe 20 of its thousands of fields. Walking the wire format
 * directly and only descending into the fields we care about is tiny, fast,
 * and needs no .proto files (the field numbers live in save.ts).
 *
 * Wire types: 0 varint, 1 fixed64, 2 length-delimited, 5 fixed32.
 */
import { hex64 } from './bytes';

export interface Field {
  /** Field number. */
  n: number;
  wire: number;
  /** varint: low/high 32 bits. fixed: offset into the buffer. len: the bytes. */
  lo: number;
  hi: number;
  bytes?: Uint8Array;
  view?: DataView;
  at?: number;
}

/** Decode one message level into its fields (nested messages stay as bytes). */
export function fields(buf: Uint8Array): Field[] {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const out: Field[] = [];
  let p = 0;
  const varint = (): [number, number] => {
    let lo = 0;
    let hi = 0;
    for (let shift = 0; shift < 64; shift += 7) {
      const b = buf[p++];
      const bits = b & 0x7f;
      if (shift < 28) lo |= bits << shift;
      else if (shift === 28) {
        lo |= (bits & 0x0f) << 28;
        hi |= bits >> 4;
      } else hi |= bits << (shift - 32);
      if (!(b & 0x80)) break;
    }
    return [lo >>> 0, hi >>> 0];
  };
  while (p < buf.length) {
    const [tag] = varint();
    const n = tag >>> 3;
    const wire = tag & 7;
    if (wire === 0) {
      const [lo, hi] = varint();
      out.push({ n, wire, lo, hi });
    } else if (wire === 1) {
      out.push({ n, wire, lo: view.getUint32(p, true), hi: view.getUint32(p + 4, true), view, at: p });
      p += 8;
    } else if (wire === 2) {
      const [len] = varint();
      out.push({ n, wire, lo: len, hi: 0, bytes: buf.subarray(p, p + len) });
      p += len;
    } else if (wire === 5) {
      out.push({ n, wire, lo: view.getUint32(p, true), hi: 0, view, at: p });
      p += 4;
    } else {
      throw new Error(`Unsupported protobuf wire type ${wire}`);
    }
  }
  return out;
}

/** Convenience view over a decoded message. */
export class Msg {
  readonly f: Field[];
  constructor(buf: Uint8Array) {
    this.f = fields(buf);
  }
  all(n: number): Field[] {
    return this.f.filter((x) => x.n === n);
  }
  first(n: number): Field | undefined {
    return this.f.find((x) => x.n === n);
  }
  uint(n: number, dflt = 0): number {
    const x = this.first(n);
    return x ? x.lo : dflt;
  }
  id(n: number): string {
    const x = this.first(n);
    return x ? hex64(x.hi, x.lo) : '0'.repeat(16);
  }
  float(n: number, dflt = 0): number {
    const x = this.first(n);
    return x?.view && x.at !== undefined ? x.view.getFloat32(x.at, true) : dflt;
  }
  str(n: number): string {
    const x = this.first(n);
    return x?.bytes ? new TextDecoder().decode(x.bytes) : '';
  }
  bytes(n: number): Uint8Array | undefined {
    return this.first(n)?.bytes;
  }
  msg(n: number): Msg | undefined {
    const b = this.bytes(n);
    return b ? new Msg(b) : undefined;
  }
  msgs(n: number): Msg[] {
    return this.all(n).flatMap((x) => (x.bytes ? [new Msg(x.bytes)] : []));
  }
  /** Repeated 64-bit ids, packed (one length-delimited blob) or not. */
  ids(n: number): string[] {
    const out: string[] = [];
    for (const x of this.all(n)) {
      if (x.wire === 2 && x.bytes) {
        const v = new DataView(x.bytes.buffer, x.bytes.byteOffset, x.bytes.byteLength);
        for (let i = 0; i + 8 <= x.bytes.length; i += 8) out.push(hex64(v.getUint32(i + 4, true), v.getUint32(i, true)));
      } else out.push(hex64(x.hi, x.lo));
    }
    return out;
  }
  /** Repeated 64-bit ids stored as varints (not fixed64), packed or not. */
  varIds(n: number): string[] {
    const out: string[] = [];
    for (const x of this.all(n)) {
      if (x.wire === 2 && x.bytes) {
        const sub = fields(packedAsFields(x.bytes));
        for (const v of sub) out.push(hex64(v.hi, v.lo));
      } else out.push(hex64(x.hi, x.lo));
    }
    return out;
  }
  /** Repeated varints, packed or not. */
  uints(n: number): number[] {
    const out: number[] = [];
    for (const x of this.all(n)) {
      if (x.wire === 2 && x.bytes) {
        let p = 0;
        while (p < x.bytes.length) {
          let v = 0;
          let shift = 0;
          for (;;) {
            const b = x.bytes[p++];
            v += (b & 0x7f) * 2 ** shift;
            if (!(b & 0x80)) break;
            shift += 7;
          }
          out.push(v);
        }
      } else out.push(x.lo);
    }
    return out;
  }
}

/** Re-tag packed varints as field-1 varints so `fields` can decode them with 64-bit precision. */
function packedAsFields(bytes: Uint8Array): Uint8Array {
  const out: number[] = [];
  for (let p = 0; p < bytes.length; ) {
    out.push(0x08); // field 1, wire 0
    let b: number;
    do {
      b = bytes[p++];
      out.push(b);
    } while (b & 0x80 && p < bytes.length);
  }
  return new Uint8Array(out);
}
