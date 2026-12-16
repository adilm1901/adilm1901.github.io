/**
 * Little-endian binary writer: the mirror image of ripper/bytes.ts's Reader.
 * Grows as needed; `bytes()` returns exactly what was written.
 */
export class Writer {
  private buf = new Uint8Array(1024);
  private view = new DataView(this.buf.buffer);
  pos = 0;

  private need(n: number): void {
    if (this.pos + n <= this.buf.length) return;
    let size = this.buf.length * 2;
    while (size < this.pos + n) size *= 2;
    const next = new Uint8Array(size);
    next.set(this.buf);
    this.buf = next;
    this.view = new DataView(next.buffer);
  }

  u8(v: number): void {
    this.need(1);
    this.view.setUint8(this.pos++, v);
  }
  u16(v: number): void {
    this.need(2);
    this.view.setUint16(this.pos, v, true);
    this.pos += 2;
  }
  u32(v: number): void {
    this.need(4);
    this.view.setUint32(this.pos, v >>> 0, true);
    this.pos += 4;
  }
  i32(v: number): void {
    this.need(4);
    this.view.setInt32(this.pos, v, true);
    this.pos += 4;
  }
  f32(v: number): void {
    this.need(4);
    this.view.setFloat32(this.pos, v, true);
    this.pos += 4;
  }
  /** 64-bit id from 16 hex digits (stored low word first, like the Reader). */
  id64(hex: string): void {
    const h = hex.padStart(16, '0');
    this.u32(parseInt(h.slice(8), 16));
    this.u32(parseInt(h.slice(0, 8), 16));
  }
  bytes(b: Uint8Array): void {
    this.need(b.length);
    this.buf.set(b, this.pos);
    this.pos += b.length;
  }
  /** .NET BinaryWriter.Write(string): 7-bit-encoded byte length, then the bytes. */
  dotnetString(s: string, encoding: 'utf-16be' | 'utf-8'): void {
    let data: Uint8Array;
    if (encoding === 'utf-8') data = new TextEncoder().encode(s);
    else {
      data = new Uint8Array(s.length * 2);
      for (let i = 0; i < s.length; i++) {
        data[i * 2] = s.charCodeAt(i) >> 8;
        data[i * 2 + 1] = s.charCodeAt(i) & 0xff;
      }
    }
    let n = data.length;
    do {
      this.u8((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
      n >>>= 7;
    } while (n);
    this.bytes(data);
  }
  /** Overwrite a u32 already written (for offsets known only later). */
  patchU32(at: number, v: number): void {
    this.view.setUint32(at, v >>> 0, true);
  }

  result(): Uint8Array {
    return this.buf.slice(0, this.pos);
  }
}
