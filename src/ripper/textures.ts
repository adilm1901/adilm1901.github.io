/**
 * Decoders for the Sims 4 texture formats, all to plain RGBA:
 *
 *   LRLE  EA's run-length format for skin textures (4×4 pixel blocks, an
 *         optional colour palette)
 *   DDS   standard DirectDraw Surface: DXT1/DXT5 block compression or raw BGRA
 *   DST   a DDS whose DXT blocks are "shuffled": all endpoints first, then all
 *         indices, which compresses better; we un-shuffle and decode as DXT
 */
import { Reader } from './bytes';

export interface Img {
  width: number;
  height: number;
  /** RGBA, row 0 = top. */
  rgba: Uint8ClampedArray;
}

// ---- LRLE --------------------------------------------------------------------------------
export function decodeLRLE(data: Uint8Array): Img {
  const r = new Reader(data);
  if (r.u32() !== 0x454c524c) throw new Error('Not an LRLE texture');
  const version = r.u32();
  const width = r.u16();
  const height = r.u16();
  const mipCount = r.u32();
  const offsets: number[] = [];
  for (let i = 0; i < mipCount; i++) offsets.push(r.i32());
  let palette: Uint8Array | undefined;
  if (version === 0x32303056) palette = r.bytes(r.u32() * 4); // "V002": colour palette
  const start = r.pos;
  const end = mipCount > 1 ? start + (offsets[1] - offsets[0]) : data.length;
  const mip = data.subarray(start, end);

  const px = new Uint8Array(width * height * 4); // BGRA, in 4×4-block order
  let p = 0;
  let o = 0;
  // Variable-length counts: low bits in the op byte, 7 more bits per continuation byte.
  const run = (firstShift: number, firstBits: number): number => {
    let count = (mip[p] & 0x7f) >> firstShift;
    let shift = firstBits;
    while (mip[p] & 0x80) {
      p++;
      count += (mip[p] & 0x7f) << shift;
      shift += 7;
    }
    return count;
  };
  const put = (src: Uint8Array, at: number) => {
    px[o] = src[at];
    px[o + 1] = src[at + 1];
    px[o + 2] = src[at + 2];
    px[o + 3] = src[at + 3];
    o += 4;
  };

  if (palette) {
    while (p < mip.length && o < px.length) {
      const op = mip[p];
      if ((op & 3) === 3) {
        const n = run(2, 5); // literal pixels
        p++;
        for (let i = 0; i < n; i++, p += 4) put(mip, p);
      } else if ((op & 7) === 6) {
        const n = run(3, 4); // repeat one literal pixel
        p++;
        for (let i = 0; i < n; i++) put(mip, p);
        p += 4;
      } else if ((op & 3) === 1) {
        const n = run(2, 5); // palette indexes
        p++;
        for (let i = 0; i < n; i++) {
          let idx = mip[p] & 0x7f;
          let shift = 7;
          while (mip[p] & 0x80) {
            p++;
            idx += (mip[p] & 0x7f) << shift;
            shift += 7;
          }
          put(palette, idx * 4);
          p++;
        }
      } else if ((op & 7) === 2) {
        const n = run(3, 4); // repeat palette colour, 1-byte index
        p++;
        const idx = mip[p++];
        for (let i = 0; i < n; i++) put(palette, idx * 4);
      } else if ((op & 7) === 4) {
        const n = run(3, 4); // repeat palette colour, 2-byte index
        p++;
        const idx = mip[p] | (mip[p + 1] << 8);
        p += 2;
        for (let i = 0; i < n; i++) put(palette, idx * 4);
      } else throw new Error(`Bad LRLE op 0x${op.toString(16)}`);
    }
  } else {
    // Version 1: literal runs, colour runs, zero runs and per-channel RLE runs.
    while (p < mip.length && o < px.length) {
      const op = mip[p];
      switch (op & 3) {
        case 1: {
          const n = op >> 2;
          p++;
          px.set(mip.subarray(p, p + 4 * n), o);
          o += 4 * n;
          p += 4 * n;
          break;
        }
        case 2: {
          const n = run(2, 5);
          p++;
          for (let i = 0; i < n; i++) put(mip, p);
          p += 4;
          break;
        }
        case 0: {
          const n = run(2, 5);
          p++;
          o += 4 * n;
          break;
        }
        case 3: {
          const n = op >> 2;
          p++;
          const planes = new Uint8Array(n * 4);
          let q = 0;
          while (q < n * 4) {
            const b = mip[p];
            if (b & 1) {
              let c = (b & 0x7f) >> 1;
              if (b & 0x80) c += mip[++p] << 6;
              p++;
              planes.set(mip.subarray(p, p + c), q);
              q += c;
              p += c;
            } else if (b & 2) {
              let c = (b & 0x7f) >> 2;
              if (b & 0x80) c += mip[++p] << 5;
              p++;
              planes.fill(mip[p], q, q + c);
              q += c;
              p++;
            } else {
              let c = (b & 0x7f) >> 2;
              if (b & 0x80) c += mip[++p] << 5;
              q += c;
              p++;
            }
          }
          for (let i = 0; i < n; i++) {
            px[o++] = planes[i];
            px[o++] = planes[i + n];
            px[o++] = planes[i + 2 * n];
            px[o++] = planes[i + 3 * n];
          }
          break;
        }
      }
    }
  }

  // Un-block (each 64 bytes = one 4×4 block, row by row) and BGRA → RGBA.
  const rgba = new Uint8ClampedArray(width * height * 4);
  const blocksX = width / 4;
  for (let b = 0; b * 64 < px.length; b++) {
    const bx = (b % blocksX) * 4;
    const by = Math.floor(b / blocksX) * 4;
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 4; x++) {
        const s = b * 64 + y * 16 + x * 4;
        const d = ((by + y) * width + bx + x) * 4;
        rgba[d] = px[s + 2];
        rgba[d + 1] = px[s + 1];
        rgba[d + 2] = px[s];
        rgba[d + 3] = px[s + 3];
      }
    }
  }
  return { width, height, rgba };
}

// ---- DDS / DST ---------------------------------------------------------------------------
export function decodeDDS(data: Uint8Array): Img {
  const r = new Reader(data);
  if (r.ascii(4) !== 'DDS ') throw new Error('Not a DDS texture');
  r.pos = 12;
  const height = r.u32();
  const width = r.u32();
  r.pos = 76 + 4; // pixel format: size, flags
  const pfFlags = r.u32();
  const fourcc = r.ascii(4);
  const bits = r.u32();
  const body = data.subarray(128);
  if (pfFlags & 0x4) {
    if (fourcc === 'DXT1') return dxt(width, height, body, false);
    if (fourcc === 'DXT5') return dxt(width, height, body, true);
    if (fourcc === 'DST1') return dxt(width, height, unshuffle(body, false, width, height), false);
    if (fourcc === 'DST5') return dxt(width, height, unshuffle(body, true, width, height), true);
    throw new Error(`Unsupported DDS format ${fourcc}`);
  }
  if (bits === 32) {
    const rgba = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height * 4; i += 4) {
      rgba[i] = body[i + 2];
      rgba[i + 1] = body[i + 1];
      rgba[i + 2] = body[i];
      rgba[i + 3] = body[i + 3];
    }
    return { width, height, rgba };
  }
  throw new Error(`Unsupported DDS bit depth ${bits}`);
}

/** DST stores each block field type contiguously; rebuild normal DXT blocks (mip 0 only). */
function unshuffle(src: Uint8Array, dxt5: boolean, w: number, h: number): Uint8Array {
  const blocks = Math.ceil(w / 4) * Math.ceil(h / 4);
  const total = dxt5 ? src.length / 16 : src.length / 8; // all mips are shuffled together
  const out = new Uint8Array(blocks * (dxt5 ? 16 : 8));
  if (dxt5) {
    const aEnd = 0;
    const aIdx = aEnd + total * 2;
    const cEnd = aIdx + total * 6;
    const cIdx = cEnd + total * 4;
    for (let b = 0; b < blocks; b++) {
      const d = b * 16;
      out.set(src.subarray(aEnd + b * 2, aEnd + b * 2 + 2), d);
      out.set(src.subarray(aIdx + b * 6, aIdx + b * 6 + 6), d + 2);
      out.set(src.subarray(cEnd + b * 4, cEnd + b * 4 + 4), d + 8);
      out.set(src.subarray(cIdx + b * 4, cIdx + b * 4 + 4), d + 12);
    }
  } else {
    const cEnd = 0;
    const cIdx = total * 4;
    for (let b = 0; b < blocks; b++) {
      out.set(src.subarray(cEnd + b * 4, cEnd + b * 4 + 4), b * 8);
      out.set(src.subarray(cIdx + b * 4, cIdx + b * 4 + 4), b * 8 + 4);
    }
  }
  return out;
}

function dxt(width: number, height: number, src: Uint8Array, dxt5: boolean): Img {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const bw = Math.ceil(width / 4);
  const bh = Math.ceil(height / 4);
  const size = dxt5 ? 16 : 8;
  const col = new Uint8Array(16);
  const alpha = new Uint8Array(8);
  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      const b = (by * bw + bx) * size;
      const c = dxt5 ? b + 8 : b;
      const c0 = src[c] | (src[c + 1] << 8);
      const c1 = src[c + 2] | (src[c + 3] << 8);
      const rgb = (v: number, i: number) => {
        col[i * 4] = ((v >> 11) & 31) * 255 / 31;
        col[i * 4 + 1] = ((v >> 5) & 63) * 255 / 63;
        col[i * 4 + 2] = (v & 31) * 255 / 31;
        col[i * 4 + 3] = 255;
      };
      rgb(c0, 0);
      rgb(c1, 1);
      for (let k = 0; k < 3; k++) {
        if (c0 > c1 || dxt5) {
          col[8 + k] = (2 * col[k] + col[4 + k]) / 3;
          col[12 + k] = (col[k] + 2 * col[4 + k]) / 3;
        } else {
          col[8 + k] = (col[k] + col[4 + k]) / 2;
          col[12 + k] = 0;
        }
      }
      col[11] = 255;
      col[15] = c0 > c1 || dxt5 ? 255 : 0;
      if (dxt5) {
        const a0 = src[b];
        const a1 = src[b + 1];
        alpha[0] = a0;
        alpha[1] = a1;
        for (let k = 1; k < 7; k++) {
          if (a0 > a1) alpha[k + 1] = ((7 - k) * a0 + k * a1) / 7;
          else if (k < 5) alpha[k + 1] = ((5 - k) * a0 + k * a1) / 5;
          else alpha[k + 1] = k === 5 ? 0 : 255;
        }
      }
      const bitsLo = src[b + 2] | (src[b + 3] << 8) | (src[b + 4] << 16);
      const bitsHi = src[b + 5] | (src[b + 6] << 8) | (src[b + 7] << 16);
      const idx = src[c + 4] | (src[c + 5] << 8) | (src[c + 6] << 16) | (src[c + 7] << 24);
      for (let i = 0; i < 16; i++) {
        const x = bx * 4 + (i & 3);
        const y = by * 4 + (i >> 2);
        if (x >= width || y >= height) continue;
        const ci = (idx >>> (i * 2)) & 3;
        const d = (y * width + x) * 4;
        rgba[d] = col[ci * 4];
        rgba[d + 1] = col[ci * 4 + 1];
        rgba[d + 2] = col[ci * 4 + 2];
        rgba[d + 3] = dxt5 ? alpha[i < 8 ? (bitsLo >> (i * 3)) & 7 : (bitsHi >> ((i - 8) * 3)) & 7] : col[ci * 4 + 3];
      }
    }
  }
  return { width, height, rgba };
}

// ---- RLE2 ---------------------------------------------------------------------------------
/**
 * RLE2: DXT5 blocks run-length encoded by kind. A command list says "N fully
 * transparent blocks", "N opaque blocks" (colour data only) or "N blocks with
 * their own alpha"; the block fields are stored in separate streams.
 */
export function decodeRLE2(data: Uint8Array): Img {
  const r = new Reader(data);
  if (r.ascii(4) !== 'DXT5') throw new Error('Not an RLE2 texture');
  const version = r.ascii(4);
  if (version !== 'RLE2' && version !== 'RLES') throw new Error(`Unsupported RLE version ${version}`);
  const width = r.u16();
  const height = r.u16();
  const mips = r.u16();
  r.u16();
  // Per mip: command stream, colour endpoints, colour indices, alpha endpoints, alpha indices (+ spec for RLES).
  const cmd = r.i32();
  let c0 = r.i32();
  let c1 = r.i32();
  const colourStart = c0;
  let a0 = r.i32();
  let a1 = r.i32();
  if (version === 'RLES') r.i32();
  void mips; // only mip 0 is decoded
  const blocks = Math.ceil(width / 4) * Math.ceil(height / 4);
  const out = new Uint8Array(blocks * 16);
  const OPAQUE = [0x00, 0x05, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff];
  let b = 0;
  let p = cmd;
  while (b < blocks && p + 1 < colourStart) {
    const command = data[p] | (data[p + 1] << 8);
    p += 2;
    const op = command & 3;
    const count = command >> 2;
    for (let i = 0; i < count && b < blocks; i++, b++) {
      const d = b * 16;
      if (op === 0) continue; // fully transparent: all zero (alpha endpoints 0,0)
      if (op === 1) {
        out.set(data.subarray(a0, a0 + 2), d);
        out.set(data.subarray(a1, a1 + 6), d + 2);
        a0 += 2;
        a1 += 6;
      } else out.set(OPAQUE, d);
      out.set(data.subarray(c0, c0 + 4), d + 8);
      out.set(data.subarray(c1, c1 + 4), d + 12);
      c0 += 4;
      c1 += 4;
    }
  }
  return dxt(width, height, out, true);
}
