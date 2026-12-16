// End-to-end: build a package from test layers, then read it back with the ripper's
// readers (the same ones that read the game) and check every field that matters.
import { writeFile } from 'node:fs/promises';
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Package, fileSource } from '../src/ripper/dbpf';
import { parseCasp } from '../src/ripper/formats';
import { decodeLRLE } from '../src/ripper/textures';
import { readCasp } from '../src/pack/casp';
import { buildPackage, slotsFor, swatchColour, SLOTS } from '../src/pack/makeup';
const W = 1024, H = 2048;
const blob = (cx: number, cy: number, r: number, rgb: [number, number, number]) => {
  const rgba = new Uint8ClampedArray(W * H * 4);
  for (let y = cy - r; y < cy + r; y++) for (let x = cx - r; x < cx + r; x++) { const d = Math.hypot(x - cx, y - cy) / r; if (d >= 1) continue; const i = (y * W + x) * 4; rgba.set([...rgb, 255 * (1 - d)], i); }
  return { width: W, height: H, rgba };
};
const items = [
  { name: 'Test Red Lips', slot: slotsFor('lipstick')[0], method: 4, image: blob(512, 860, 40, [200, 30, 50]) },
  { name: 'Test Freckles', slot: slotsFor('freckles')[0], method: 0, image: blob(400, 700, 30, [120, 70, 40]) },
  { name: 'Test Mole', slot: SLOTS.find((s) => s.id === 'moleLeftCheek')!, method: 0, image: blob(380, 760, 6, [40, 25, 20]) },
].map((i) => ({ ...i, colour: swatchColour(i.image) }));
const pkg = await buildPackage(items, 'Tester');
await writeFile(join(tmpdir(), "test-makeup.package"), pkg);
const p = await Package.open(fileSource(new File([pkg as BlobPart], 'test.package')));
console.log('package', pkg.length, 'bytes,', p.entries.length, 'resources');
for (const e of p.entries) {
  const d = await p.read(e);
  if (e.type === 0x034aeecb) {
    const c = readCasp(d), simple = parseCasp(d);
    const tex = c.links[c.textureIndex];
    const t = p.entries.find((x) => x.type === tex.type && x.group === tex.group && x.instance === tex.instance);
    const img = t ? decodeLRLE(await p.read(t)) : null;
    console.log(` CASP ${e.instance} "${c.name}" bt ${c.bodyType} sort ${c.sortLayer} comp ${c.compositionMethod} ag ${c.ageGender.toString(16)} flags ${c.paramFlags.toString(16)} colour ${c.colours[0].toString(16)} tags ${c.tags.length} links ${c.links.length} | ripper parse bt ${simple.bodyType} | texture ${img ? img.width + 'x' + img.height : 'MISSING'}`);
  }
}
