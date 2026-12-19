// Raw region map (0xAC16FBEC) of a CC lash, decoded.
import { Package } from '../src/ripper/dbpf';
import { nodeSource } from './nodeSource';
const dir = process.env.USERPROFILE + '/Documents/Documents/Electronic Arts/The Sims 4/Mods/';
const p = await Package.open(await nodeSource(dir + (process.argv[2] ?? 'MMSIMS Eyelash v7 Glasses.package')));
const d = await p.read(p.entries.find((e) => e.type === 0xac16fbec)!);
const v = new DataView(d.buffer, d.byteOffset, d.byteLength);
console.log('bytes', d.length, [...d].map((b) => b.toString(16).padStart(2, '0')).join(' '));
let o = 0; const u32 = () => { const x = v.getUint32(o, true); o += 4; return x; };
const ctxVer = u32(), pub = u32(), ext = u32(), delay = u32(), obj = u32();
console.log({ ctxVer, pub, ext, delay, obj });
for (let i = 0; i < pub + ext + delay; i++) { const inst = v.getBigUint64(o, true), type = v.getUint32(o + 8, true), group = v.getUint32(o + 12, true); o += 16; console.log(' key', type.toString(16), group.toString(16), inst.toString(16)); }
for (let i = 0; i < obj; i++) console.log(' obj pos', u32(), 'size', u32());
const ver = u32(), n = u32(); console.log('version', ver, 'entries', n);
for (let i = 0; i < n; i++) { const region = u32(), layer = v.getFloat32(o, true); o += 4; const repl = d[o++]; const k = u32(); const idx = []; for (let j = 0; j < k; j++) idx.push(u32()); console.log(' region', region, 'layer', layer, 'replacement', repl, 'keys', idx); }
