// Writes src/data/caspTemplates.json: for each in-game slot a makeup layer can
// export to, the CAS part settings EA uses there (body type, flags, CAS filter
// tags, slider ranges, stacking order, ages), copied from one EA reference part.
// Settings only: no names, textures or other EA content.
// Usage: npx tsx tools/buildCaspTemplates.ts "C:/Games/The Sims 4"
import { writeFile } from 'node:fs/promises';
import { gameSources } from '../src/ripper/folders';
import { GameFiles, T } from '../src/ripper/gameFiles';
import { readCasp } from '../src/pack/casp';
import { diskFolder } from './pipeline-folder';

const SLOTS: { id: string; label: string; layers: string[]; ref: string }[] = [
  { id: 'lipstick', label: 'Lipstick', layers: ['lipstick'], ref: 'yfMakeupLipstick_LowSheen_Coral' },
  { id: 'eyeshadow', label: 'Eyeshadow', layers: ['eyeshadow'], ref: 'yfMakeupEyeshadow_' },
  { id: 'eyeliner', label: 'Eyeliner', layers: ['eyeliner'], ref: 'yfMakeupEyeliner_CatEye' },
  { id: 'blush', label: 'Blush', layers: ['blush'], ref: 'yfMakeupBlush_Pink' },
  { id: 'facepaint', label: 'Face paint', layers: ['facepaint'], ref: 'yuMakeupFacepaint_Happy' },
  // Hand-made until this script is next run: written without the game to hand, from the makeup slots plus browSurvey's findings.
  { id: 'brows', label: 'Eyebrows', layers: ['brows'], ref: 'yfMakeupEyebrow' },
  { id: 'freckles', label: 'Freckles', layers: ['freckles'], ref: 'yuSkinDetail_FrecklesFace' },
  { id: 'moleLeftLip', label: 'Mole: left lip', layers: ['moles'], ref: 'yuSkinDetail_MoleLtLip' },
  { id: 'moleRightLip', label: 'Mole: right lip', layers: ['moles'], ref: 'yuSkinDetail_MoleRtLip' },
  { id: 'moleLeftCheek', label: 'Mole: left cheek', layers: ['moles'], ref: 'yuSkinDetail_MoleLtCheek' },
  { id: 'moleRightCheek', label: 'Mole: right cheek', layers: ['moles'], ref: 'yuSkinDetail_MoleRtCheek' },
  { id: 'moleFace', label: 'Moles: face', layers: ['moles'], ref: 'yuSkinDetail_MoleFace' },
  { id: 'creaseForehead', label: 'Detail: forehead crease', layers: ['skindetail'], ref: 'yuSkinDetail_CreaseForehead' },
  { id: 'creaseMouth', label: 'Detail: mouth crease', layers: ['skindetail'], ref: 'yuSkinDetail_CreaseMouth' },
  { id: 'brow', label: 'Detail: brow', layers: ['skindetail'], ref: 'yuSkinDetail_Brow_' },
  { id: 'eyeSocket', label: 'Detail: eye socket', layers: ['skindetail'], ref: 'yuSkinDetail_EyeSocket_' },
  { id: 'eyelid', label: 'Detail: eyelid', layers: ['skindetail'], ref: 'yuSkinDetail_EyeLid_' },
  { id: 'mouth', label: 'Detail: mouth', layers: ['skindetail'], ref: 'yuSkinDetail_Mouth_' },
  { id: 'cheekLeft', label: 'Detail: left cheek', layers: ['skindetail'], ref: 'yuSkinDetail_CheekLeft_' },
  { id: 'cheekRight', label: 'Detail: right cheek', layers: ['skindetail'], ref: 'yuSkinDetail_CheekRight_' },
];

const g = await GameFiles.load(await gameSources(diskFolder(process.argv[2] ?? 'C:/Games/The Sims 4')));
const found = new Map<string, ReturnType<typeof readCasp>>();
for (const f of g.all(T.CASP)) {
  if (found.size === SLOTS.length) break;
  let c; try { c = readCasp(await f.pkg.read(f.entry)); } catch { continue; }
  if (c.version !== 46) continue;
  for (const s of SLOTS) if (!found.has(s.id) && (s.id === 'brows' ? c.bodyType === 34 && c.species === 1 : c.name.startsWith(s.ref))) found.set(s.id, c);
}
// Tag names come from the game's tag list in the combined tuning.
const tuning = g.all(0x62e94d38)[0];
const xml = new TextDecoder('latin1').decode(await tuning.pkg.read(tuning.entry));
const tagBlock = (anchor: string) => { const i = xml.indexOf(anchor); const a = xml.lastIndexOf('<L', i); const b = xml.indexOf('</L>', i); return [...xml.slice(a, b).matchAll(/<T ev="(\d+)">([^<]*)<\/T>/g)].map((m) => ({ value: Number(m[1]), name: m[2] })); };
const colourTags = tagBlock('>SkinHue_Red<').filter((t) => /^Color_[A-Za-z]+$/.test(t.name));
// Dropped: Color (replaced by the user's own colour), Archetype (lets the game put the
// item on random townies), Uniform/Style (EA outfit themes), unnamed 127.
const DROP = new Set([65, 69, 91, 66, 127]);
const out = SLOTS.map((s) => {
  const c = found.get(s.id);
  if (!c) throw new Error('no EA reference for ' + s.id);
  const spec = c.specularIndex ? c.links[c.specularIndex] : undefined;
  return {
    id: s.id, label: s.label, layers: s.layers,
    bodyType: c.bodyType, sortPriority: c.sortPriority, tags: c.tags.filter((t) => !DROP.has(t.category)),
    ageGender: c.ageGender, species: c.species, occultBits: c.occultBits, unknown1: c.unknown1,
    opacity: c.opacity, hue: c.hue, saturation: c.saturation, brightness: c.brightness,
    sortLayer: c.sortLayer, compositionMethod: c.compositionMethod, uvOverride: c.uvOverride,
    // EA's shared shine map for lips (a base-game resource every install has).
    specular: spec ? { type: spec.type, group: spec.group, instance: spec.instance } : undefined,
  };
});
await writeFile('src/data/caspTemplates.json', JSON.stringify({ colourTags, slots: out }, null, 1) + '\n');
console.log('colour tags', colourTags.map((t) => t.name).join(' '));
for (const t of out) console.log(t.id.padEnd(16), 'bt', t.bodyType, 'sort', t.sortLayer, 'comp', t.compositionMethod, 'ag', t.ageGender.toString(16), 'tags', t.tags.length, t.specular ? 'spec' : '');
