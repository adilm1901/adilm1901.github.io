/**
 * LRLE texture writer (type 0x2BC04EDF), the lossless format Sims 4 Studio
 * uses for CAS makeup. Lossless matters here: DXT-based formats (RLE2/DDS)
 * would blur soft makeup edges and shift colours.
 *
 * Layout ("V002"): magic "LRLE", version "V002", width u16, height u16,
 * mip count u32, one offset per mip (from the start of the mip data), the
 * colour palette (count u32 + BGRA entries), then each mip's run stream.
 *
 * Pixels are BGRA and stream in 4×4 blocks (blocks left→right, top→bottom;
 * inside a block, row by row). Every colour lives in the palette and the
 * stream only refers to it, using the three ops Sims 4 Studio's textures use
 * (counted over 62 real CC textures: nothing else ever appears):
 *   …01   list of palette indexes: count, then one varint index per pixel
 *   …010  repeat a palette colour: count, then a 1-byte index
 *   …100  repeat a palette colour: count, then a 2-byte index
 * The format also has "literal pixel" ops, but the game doesn't read them the
 * way the community decoders do: using them made makeup show up in game as
 * scattered little rectangles. So they're never written.
 * Counts are variable length: the first byte's spare bits, then 7 bits per
 * byte while the top bit is set.
 */
import type { Img } from '../ripper/textures';
import { Writer } from './writer';

export const LRLE_TYPE = 0x2bc04edf;

/** Write a count into an op byte (low `bits` bits are the op code) plus continuation bytes. */
function op(w: Writer, code: number, codeBits: number, count: number): void {
  const firstBits = 7 - codeBits;
  const first = count & ((1 << firstBits) - 1);
  let rest = count >>> firstBits;
  w.u8(code | (first << codeBits) | (rest ? 0x80 : 0));
  while (rest) {
    const b = rest & 0x7f;
    rest >>>= 7;
    w.u8(b | (rest ? 0x80 : 0));
  }
}

/** BGRA pixels of one mip in 4×4-block order, as 32-bit keys (B | G<<8 | R<<16 | A<<24). */
function blockOrder(img: Img): Uint32Array {
  const { width: w, height: h, rgba } = img;
  const out = new Uint32Array(w * h);
  let o = 0;
  for (let by = 0; by < h; by += 4)
    for (let bx = 0; bx < w; bx += 4)
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const i = ((by + y) * w + bx + x) * 4;
          const a = rgba[i + 3];
          // Fully clear pixels carry no colour: store them all as 0 so they form long runs.
          out[o++] = a === 0 ? 0 : (rgba[i + 2] | (rgba[i + 1] << 8) | (rgba[i] << 16) | (a << 24)) >>> 0;
        }
  return out;
}

/** Half-size mip with alpha-weighted colour (so clear pixels don't darken edges). */
export function halve(img: Img): Img {
  const w = Math.max(1, img.width >> 1);
  const h = Math.max(1, img.height >> 1);
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const i = ((y * 2 + dy) * img.width + x * 2 + dx) * 4;
          const pa = img.rgba[i + 3];
          r += img.rgba[i] * pa;
          g += img.rgba[i + 1] * pa;
          b += img.rgba[i + 2] * pa;
          a += pa;
        }
      const o = (y * w + x) * 4;
      if (a) {
        rgba[o] = r / a;
        rgba[o + 1] = g / a;
        rgba[o + 2] = b / a;
      }
      rgba[o + 3] = a / 4;
    }
  return { width: w, height: h, rgba };
}

/** Variable-length palette index: 7 bits per byte, low bits first. */
function varint(w: Writer, n: number): void {
  do {
    w.u8((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
    n >>>= 7;
  } while (n);
}

function encodeMip(px: Uint32Array, palette: Map<number, number>): Uint8Array {
  const w = new Writer();
  const list: number[] = [];
  const flush = () => {
    if (!list.length) return;
    op(w, 1, 2, list.length);
    for (const i of list) varint(w, i);
    list.length = 0;
  };
  for (let i = 0; i < px.length; ) {
    let n = 1;
    while (i + n < px.length && px[i + n] === px[i]) n++;
    const idx = palette.get(px[i])!;
    if (n >= 2 && idx < 0x10000) {
      flush();
      op(w, idx < 0x100 ? 2 : 4, 3, n);
      if (idx < 0x100) w.u8(idx);
      else w.u16(idx);
    } else for (let k = 0; k < n; k++) list.push(idx);
    i += n;
  }
  flush();
  return w.result();
}

/** Encode an image (width and height multiples of 4) with a full mip chain down to 4 px. */
export function encodeLRLE(img: Img): Uint8Array {
  if (img.width % 4 || img.height % 4) throw new Error('LRLE needs sizes that are multiples of 4');
  const mips: Img[] = [img];
  while (mips.at(-1)!.width > 4 && mips.at(-1)!.height > 4) mips.push(halve(mips.at(-1)!));
  const streams = mips.map(blockOrder);

  // Palette: every colour used, most-used first so common ones get 1-byte indexes.
  const uses = new Map<number, number>();
  for (const px of streams) for (const c of px) uses.set(c, (uses.get(c) ?? 0) + 1);
  const colours = [...uses].sort((a, b) => b[1] - a[1]).map(([c]) => c);
  const palette = new Map(colours.map((c, i) => [c, i]));

  const data = streams.map((px) => encodeMip(px, palette));
  const w = new Writer();
  w.u32(0x454c524c); // "LRLE"
  w.u32(0x32303056); // "V002"
  w.u16(img.width);
  w.u16(img.height);
  w.u32(mips.length);
  let at = 0;
  for (const d of data) {
    w.u32(at);
    at += d.length;
  }
  w.u32(colours.length);
  for (const c of colours) w.u32(c);
  for (const d of data) w.bytes(d);
  return w.result();
}
