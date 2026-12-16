/**
 * Little-endian binary reader. Every Sims 4 resource is little-endian, packed
 * C structs, so one cursor-based reader covers all of them.
 *
 * 64-bit ids (instances, hashes) are kept as 16-char hex strings rather than
 * BigInt: they are only ever compared and used as Map keys, and strings are
 * cheaper for that than BigInts.
 */
export class Reader {
  readonly view: DataView;
  pos: number;

  constructor(bytes: Uint8Array, pos = 0) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    this.pos = pos;
  }

  get length(): number {
    return this.view.byteLength;
  }
  get remaining(): number {
    return this.view.byteLength - this.pos;
  }

  u8(): number {
    return this.view.getUint8(this.pos++);
  }
  u16(): number {
    const v = this.view.getUint16(this.pos, true);
    this.pos += 2;
    return v;
  }
  i16(): number {
    const v = this.view.getInt16(this.pos, true);
    this.pos += 2;
    return v;
  }
  u32(): number {
    const v = this.view.getUint32(this.pos, true);
    this.pos += 4;
    return v;
  }
  i32(): number {
    const v = this.view.getInt32(this.pos, true);
    this.pos += 4;
    return v;
  }
  f32(): number {
    const v = this.view.getFloat32(this.pos, true);
    this.pos += 4;
    return v;
  }
  /** 64-bit id as hex (high word first, so it reads like the usual 0x… notation). */
  id64(): string {
    const lo = this.u32();
    const hi = this.u32();
    return hex64(hi, lo);
  }
  bytes(n: number): Uint8Array {
    const out = new Uint8Array(this.view.buffer, this.view.byteOffset + this.pos, n);
    this.pos += n;
    return out;
  }
  skip(n: number): void {
    this.pos += n;
  }
  ascii(n: number): string {
    let s = '';
    for (let i = 0; i < n; i++) s += String.fromCharCode(this.u8());
    return s;
  }
  /** .NET BinaryReader.ReadString: 7-bit-encoded byte length, then the bytes. */
  dotnetString(encoding: 'utf-16be' | 'utf-8' = 'utf-8'): string {
    let len = 0;
    let shift = 0;
    for (;;) {
      const b = this.u8();
      len |= (b & 0x7f) << shift;
      if (!(b & 0x80)) break;
      shift += 7;
    }
    return new TextDecoder(encoding).decode(this.bytes(len));
  }
  /** Type, group, instance in "ITG" order (used by SMOD/Sculpt/BOND/BGEO key lists). */
  keyITG(): Key {
    const instance = this.id64();
    const type = this.u32();
    const group = this.u32();
    return { type, group, instance };
  }
  /** Instance, group, type ("IGT" order, used by CASP's resource table). */
  keyIGT(): Key {
    const instance = this.id64();
    const group = this.u32();
    const type = this.u32();
    return { type, group, instance };
  }
  /** Type, group, instance ("TGI" order, used by GEOM). */
  keyTGI(): Key {
    const type = this.u32();
    const group = this.u32();
    const instance = this.id64();
    return { type, group, instance };
  }
}

export interface Key {
  type: number;
  group: number;
  /** 16 hex digits, lowercase. */
  instance: string;
}

export function hex64(hi: number, lo: number): string {
  return (hi >>> 0).toString(16).padStart(8, '0') + (lo >>> 0).toString(16).padStart(8, '0');
}

export function hex32(n: number): string {
  return (n >>> 0).toString(16).padStart(8, '0');
}

export const isZeroId = (id: string): boolean => /^0+$/.test(id);

/**
 * FNV-1 64-bit hash of a lower-cased ASCII name. EA derives many resource
 * instances from names this way (e.g. the rig "auRig").
 */
export function fnv64(name: string): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  for (const ch of name.toLowerCase()) {
    h = (h * prime) & 0xffffffffffffffffn;
    h ^= BigInt(ch.charCodeAt(0) & 0xff);
  }
  return h.toString(16).padStart(16, '0');
}

/** Same hash, 32-bit (bone names in rigs/GEOM bone tables). */
export function fnv32(name: string): number {
  let h = 0x811c9dc5;
  for (const ch of name.toLowerCase()) {
    h = Math.imul(h, 0x01000193) >>> 0;
    h = (h ^ (ch.charCodeAt(0) & 0xff)) >>> 0;
  }
  return h;
}
