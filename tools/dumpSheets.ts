// Write the painted texture of an e2e package and a JSON for tools/lashDraw.py's textured view. Args: package, out png (raw RGBA alongside).
import { writeFileSync } from 'node:fs';
import { Package } from '../src/ripper/dbpf';
import { decodeRLE2 } from '../src/ripper/textures';
import { nodeSource } from './nodeSource';
const p = await Package.open(await nodeSource(process.argv[2])); const t = decodeRLE2(await p.read(p.entries.find((e) => e.type === 0x3453cf95)!));
const x0 = t.width / 2, y0 = t.height / 16, w = t.width / 4, h = t.height / 16; const o = new Uint8Array(w * h * 4); for (let y = 0; y < h; y++) o.set(t.rgba.subarray(((y0 + y) * t.width + x0) * 4, ((y0 + y) * t.width + x0 + w) * 4), y * w * 4);
writeFileSync(process.argv[3], o); console.log(w, h);
