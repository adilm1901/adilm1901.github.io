// Re-encode real Sims 4 Studio LRLE textures with our encoder and compare structure with the originals.
import { Package } from '../src/ripper/dbpf';
import { decodeLRLE } from '../src/ripper/textures';
import { encodeLRLE } from '../src/pack/lrle';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
function describe(d: Uint8Array) {
  const v = new DataView(d.buffer, d.byteOffset);
  const mips = v.getUint32(12, true);
  const offs = Array.from({ length: mips }, (_, i) => v.getUint32(16 + i * 4, true));
  let pos = 16 + mips * 4;
  const pal = v.getUint32(pos, true); pos += 4;
  const palStart = pos; pos += pal * 4;
  const ops: Record<string, number> = {};
  const mipLens = offs.map((o, i) => (i + 1 < mips ? offs[i + 1] : d.length - pos) - o);
  // walk every mip, counting ops and pixels
  const px: number[] = [];
  for (let m = 0; m < mips; m++) {
    let p = pos + offs[m]; const end = p + mipLens[m]; let n = 0;
    const run = (shift: number) => { let c = (d[p] & 0x7f) >> shift, s = 7 - shift; while (d[p] & 0x80) { p++; c += (d[p] & 0x7f) << s; s += 7; } return c; };
    while (p < end) {
      const op = d[p];
      if ((op & 3) === 1) { const c = run(2); p++; for (let i = 0; i < c; i++) { while (d[p] & 0x80) p++; p++; } n += c; ops.list = (ops.list ?? 0) + 1; }
      else if ((op & 7) === 2) { n += run(3); p += 2; ops.rep8 = (ops.rep8 ?? 0) + 1; }
      else if ((op & 7) === 4) { n += run(3); p += 3; ops.rep16 = (ops.rep16 ?? 0) + 1; }
      else { ops['other' + (op & 7)] = (ops['other' + (op & 7)] ?? 0) + 1; break; }
    }
    px.push(n);
  }
  const alphaOfPal0 = d[palStart + 3];
  return { magic: String.fromCharCode(...d.subarray(0, 8)), w: v.getUint16(8, true), h: v.getUint16(10, true), mips, offs0: offs[0], pal, pal0: Array.from(d.subarray(palStart, palStart + 4)).join(','), alphaOfPal0, mipPx: px.join(','), ops: JSON.stringify(ops), bytes: d.length };
}
for (const f of ['TwistedCat_Prism_Lipstick.package', 'MMSIMS Eyeshadow 2.package', 'NESURII_OpalHighlight-Facepaint.package']) {
  const p = await Package.open(await nodeSource(dir + f));
  const orig = await p.read(p.entries.find((x) => x.type === 0x2bc04edf)!);
  const ours = encodeLRLE(decodeLRLE(orig));
  const a = describe(orig), b = describe(ours);
  console.log('==', f);
  for (const k of Object.keys(a) as (keyof typeof a)[]) console.log(`  ${k.padEnd(12)} S4S ${String(a[k]).padEnd(60)} ours ${b[k]}${a[k] === b[k] ? '' : '   <-- differs'}`);
}
// Do S4S runs/lists cross 16-pixel (4×4 block) boundaries, and how long do they get?
for (const [label, d] of await (async () => { const out: [string, Uint8Array][] = []; for (const f of ['TwistedCat_Prism_Lipstick.package', 'NESURII_OpalHighlight-Facepaint.package']) { const p = await Package.open(await nodeSource(dir + f)); const o = await p.read(p.entries.find((x) => x.type === 0x2bc04edf)!); out.push(['S4S ' + f.slice(0, 12), o], ['ours ' + f.slice(0, 12), encodeLRLE(decodeLRLE(o))]); } return out; })()) {
  const v = new DataView(d.buffer, d.byteOffset); const mips = v.getUint32(12, true);
  let p = 16 + mips * 4; const pal = v.getUint32(p, true); p += 4 + pal * 4;
  const end = p + v.getUint32(20, true);
  let px = 0, cross = 0, maxList = 0, maxRep = 0, n1rep = 0;
  const run = (shift: number) => { let c = (d[p] & 0x7f) >> shift, s = 7 - shift; while (d[p] & 0x80) { p++; c += (d[p] & 0x7f) << s; s += 7; } return c; };
  while (p < end) {
    const op = d[p]; let c;
    if ((op & 3) === 1) { c = run(2); p++; for (let i = 0; i < c; i++) { while (d[p] & 0x80) p++; p++; } maxList = Math.max(maxList, c); }
    else { c = run(3); p += (op & 7) === 2 ? 2 : 3; maxRep = Math.max(maxRep, c); if (c === 1) n1rep++; }
    if (Math.floor(px / 16) !== Math.floor((px + c - 1) / 16)) cross++;
    px += c;
  }
  console.log(label.padEnd(26), 'ops crossing a block', cross, 'max list', maxList, 'max repeat', maxRep, 'repeats of 1', n1rep);
}
