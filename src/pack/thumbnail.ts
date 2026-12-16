/**
 * CAS swatch thumbnails: a 104×148 JPEG with its transparency stored as a
 * PNG inside an extra JPEG segment:
 *
 *   FFD8 (start) | FFE0 JFIF header | FFE0 len "ALFA" u32-BE size <PNG> | rest of the JPEG
 *
 * JPEG viewers skip the unknown segment; the game reads the mask from it, so
 * the swatch shows the head without a box around it. The mask PNG is
 * greyscale: white = opaque.
 */
export const THUMB_W = 104;
export const THUMB_H = 148;

function toBlob(c: HTMLCanvasElement, type: string, quality?: number): Promise<Uint8Array> {
  return new Promise((resolve, reject) =>
    c.toBlob(async (b) => (b ? resolve(new Uint8Array(await b.arrayBuffer())) : reject(new Error(`Couldn't encode ${type}`))), type, quality),
  );
}

export async function encodeThumbnail(img: ImageData): Promise<Uint8Array> {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d')!;

  // Colour: flatten onto a soft grey so edges don't go black where alpha fades.
  const flat = new ImageData(img.width, img.height);
  const mask = new ImageData(img.width, img.height);
  for (let i = 0; i < img.data.length; i += 4) {
    const a = img.data[i + 3] / 255;
    for (let j = 0; j < 3; j++) flat.data[i + j] = img.data[i + j] * a + 200 * (1 - a);
    flat.data[i + 3] = 255;
    mask.data[i] = mask.data[i + 1] = mask.data[i + 2] = img.data[i + 3];
    mask.data[i + 3] = 255;
  }
  ctx.putImageData(flat, 0, 0);
  const jpeg = await toBlob(c, 'image/jpeg', 0.92);
  ctx.putImageData(mask, 0, 0);
  const png = await toBlob(c, 'image/png');

  // Insert the ALFA segment right after the JFIF header (or after FFD8 if there is none).
  let at = 2;
  if (jpeg[2] === 0xff && jpeg[3] === 0xe0) at = 4 + ((jpeg[4] << 8) | jpeg[5]);
  const segLen = 2 + 4 + 4 + png.length;
  if (segLen > 0xffff) return jpeg; // mask too big for one segment: plain JPEG still works
  const seg = new Uint8Array(2 + segLen);
  const v = new DataView(seg.buffer);
  seg.set([0xff, 0xe0]);
  v.setUint16(2, segLen);
  seg.set([0x41, 0x4c, 0x46, 0x41], 4); // "ALFA"
  v.setUint32(8, png.length);
  seg.set(png, 12);
  const out = new Uint8Array(jpeg.length + seg.length);
  out.set(jpeg.subarray(0, at));
  out.set(seg, at);
  out.set(jpeg.subarray(at), at + seg.length);
  return out;
}
