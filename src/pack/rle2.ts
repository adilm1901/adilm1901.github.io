/**
 * RLE2 texture writer (type 0x3453CF95): the format every EA and CC eye
 * accessory uses for its CAS texture.
 *
 * It's DXT5 with the blocks sorted by kind and run-length encoded:
 *   - op 0: N fully transparent blocks (no data stored),
 *   - op 1: N blocks with their own alpha (alpha + colour data stored),
 *   - op 2: N fully opaque blocks (colour data only).
 * Each block's four fields live in separate streams. Layout (as EA writes it):
 *
 *   "DXT5" "RLE2" | u16 width, height, mip count, 0
 *   per mip: offsets of [commands, colour endpoints, colour indices, alpha endpoints, alpha indices]
 *   every mip's commands | every mip's colour endpoints | … | every mip's alpha indices
 *
 * A lash texture is nearly all transparent, so the whole 1024×2048 CAS
 * texture costs a few KB. The ripper's decodeRLE2 reads it back for tests.
 */
import type { Img } from '../ripper/textures';
import { Writer } from './writer';

export const RLE2_TYPE = 0x3453cf95;

interface MipStreams {
  cmd: number[];
  colourEnds: number[];
  colourIdx: number[];
  alphaEnds: number[];
  alphaIdx: number[];
}

const rgb565 = (r: number, g: number, b: number) => ((r >> 3) << 11) | ((g >> 2) << 5) | (b >> 3);
const unpack565 = (c: number) => [((c >> 11) & 31) * 255 / 31, ((c >> 5) & 63) * 255 / 63, (c & 31) * 255 / 31];

/** DXT5 colour half: endpoints from the bounding box of the visible pixels, 4-colour palette. */
function colourBlock(px: Uint8ClampedArray | Uint8Array): { ends: number[]; idx: number[] } {
  const lo = [255, 255, 255], hi = [0, 0, 0];
  let any = false;
  for (let i = 0; i < 16; i++) {
    if (px[i * 4 + 3] === 0) continue;
    any = true;
    for (let k = 0; k < 3; k++) (lo[k] = Math.min(lo[k], px[i * 4 + k])), (hi[k] = Math.max(hi[k], px[i * 4 + k]));
  }
  if (!any) lo.fill(0), hi.fill(0);
  let c0 = rgb565(hi[0], hi[1], hi[2]);
  let c1 = rgb565(lo[0], lo[1], lo[2]);
  if (c0 < c1) [c0, c1] = [c1, c0];
  const p0 = unpack565(c0), p1 = unpack565(c1);
  const pal = [p0, p1, p0.map((v, k) => (2 * v + p1[k]) / 3), p0.map((v, k) => (v + 2 * p1[k]) / 3)];
  let bits = 0;
  for (let i = 0; i < 16; i++) {
    let best = 0, bestD = Infinity;
    if (c0 !== c1)
      pal.forEach((c, j) => {
        const d = (c[0] - px[i * 4]) ** 2 + (c[1] - px[i * 4 + 1]) ** 2 + (c[2] - px[i * 4 + 2]) ** 2;
        if (d < bestD) (bestD = d), (best = j);
      });
    bits |= best << (i * 2);
  }
  return { ends: [c0 & 255, c0 >> 8, c1 & 255, c1 >> 8], idx: [bits & 255, (bits >>> 8) & 255, (bits >>> 16) & 255, bits >>> 24] };
}

/** DXT5 alpha half: endpoints max/min, 8-level palette (a0 > a1). */
function alphaBlock(px: Uint8ClampedArray | Uint8Array): { ends: number[]; idx: number[] } {
  let a0 = 0, a1 = 255;
  for (let i = 0; i < 16; i++) (a0 = Math.max(a0, px[i * 4 + 3])), (a1 = Math.min(a1, px[i * 4 + 3]));
  const pal = [a0, a1];
  for (let k = 1; k < 7; k++) pal.push(((7 - k) * a0 + k * a1) / 7);
  const idx = new Array<number>(6).fill(0);
  if (a0 !== a1) {
    let bit = 0;
    for (let i = 0; i < 16; i++, bit += 3) {
      let best = 0;
      pal.forEach((v, j) => Math.abs(v - px[i * 4 + 3]) < Math.abs(pal[best] - px[i * 4 + 3]) && (best = j));
      for (let b = 0; b < 3; b++) if (best & (1 << b)) idx[(bit + b) >> 3] |= 1 << ((bit + b) & 7);
    }
  }
  return { ends: [a0, a1], idx };
}

function encodeMip(img: Img): MipStreams {
  const s: MipStreams = { cmd: [], colourEnds: [], colourIdx: [], alphaEnds: [], alphaIdx: [] };
  const bw = Math.max(1, Math.ceil(img.width / 4)), bh = Math.max(1, Math.ceil(img.height / 4));
  const px = new Uint8ClampedArray(64);
  let runOp = -1, run = 0;
  const flush = () => {
    while (run > 0) {
      const n = Math.min(run, 0x3fff);
      s.cmd.push((n << 2) | runOp);
      run -= n;
    }
  };
  for (let by = 0; by < bh; by++)
    for (let bx = 0; bx < bw; bx++) {
      // Gather the 4×4 block (edge pixels repeat for mips smaller than a block).
      let minA = 255, maxA = 0;
      for (let y = 0; y < 4; y++)
        for (let x = 0; x < 4; x++) {
          const sx = Math.min(img.width - 1, bx * 4 + x), sy = Math.min(img.height - 1, by * 4 + y);
          const o = (sy * img.width + sx) * 4, d = (y * 4 + x) * 4;
          for (let k = 0; k < 4; k++) px[d + k] = img.rgba[o + k];
          minA = Math.min(minA, px[d + 3]);
          maxA = Math.max(maxA, px[d + 3]);
        }
      const op = maxA === 0 ? 0 : minA === 255 ? 2 : 1;
      if (op !== runOp) flush(), (runOp = op);
      run++;
      if (op === 0) continue;
      const c = colourBlock(px);
      s.colourEnds.push(...c.ends);
      s.colourIdx.push(...c.idx);
      if (op === 1) {
        const a = alphaBlock(px);
        s.alphaEnds.push(...a.ends);
        s.alphaIdx.push(...a.idx);
      }
    }
  flush();
  return s;
}

/** Half size, averaging colour by alpha so transparent texels don't darken edges. */
function halve(img: Img): Img {
  const w = Math.max(1, img.width >> 1), h = Math.max(1, img.height >> 1);
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let dy = 0; dy < 2; dy++)
        for (let dx = 0; dx < 2; dx++) {
          const sx = Math.min(img.width - 1, x * 2 + dx), sy = Math.min(img.height - 1, y * 2 + dy);
          const o = (sy * img.width + sx) * 4, wa = img.rgba[o + 3];
          r += img.rgba[o] * wa;
          g += img.rgba[o + 1] * wa;
          b += img.rgba[o + 2] * wa;
          a += wa;
          n++;
        }
      const o = (y * w + x) * 4;
      if (a) (out[o] = r / a), (out[o + 1] = g / a), (out[o + 2] = b / a);
      out[o + 3] = Math.round(a / n);
    }
  return { width: w, height: h, rgba: out };
}

/** Encode `img` (with a full mip chain down to 1×1) as an RLE2 texture. */
export function encodeRLE2(img: Img): Uint8Array {
  const mips: MipStreams[] = [];
  let level = img;
  for (;;) {
    mips.push(encodeMip(level));
    if (level.width === 1 && level.height === 1) break;
    level = halve(level);
  }
  const w = new Writer();
  for (const c of 'DXT5RLE2') w.u8(c.charCodeAt(0));
  w.u16(img.width);
  w.u16(img.height);
  w.u16(mips.length);
  w.u16(0);
  // Offsets: each stream kind is stored for every mip before the next kind starts.
  const headerEnd = 16 + mips.length * 20;
  const kinds = ['cmd', 'colourEnds', 'colourIdx', 'alphaEnds', 'alphaIdx'] as const;
  const width = (k: (typeof kinds)[number], m: MipStreams) => (k === 'cmd' ? m.cmd.length * 2 : m[k].length);
  const starts = mips.map(() => [0, 0, 0, 0, 0]);
  let at = headerEnd;
  kinds.forEach((k, ki) => mips.forEach((m, mi) => ((starts[mi][ki] = at), (at += width(k, m)))));
  for (const s of starts) for (const o of s) w.i32(o);
  for (const k of kinds)
    for (const m of mips) {
      if (k === 'cmd') for (const c of m.cmd) w.u16(c);
      else w.bytes(Uint8Array.from(m[k]));
    }
  return w.result();
}
