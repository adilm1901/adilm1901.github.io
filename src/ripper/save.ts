/**
 * Reads the Sims out of a .save file.
 *
 * A save is a package whose type-0x0000000D resource is one protobuf
 * "SaveGameData" message. The field numbers below are EA's (from the game's
 * own protobuf definitions); only the ones the ripper needs are listed.
 */
import { Package, type ByteSource } from './dbpf';
import { Msg } from './protobuf';

const SAVE_DATA = 0x0000000d;

/** Age and gender are bit flags (the same values CASP parts use). */
export const AGE: Record<number, string> = {
  0x1: 'Baby',
  0x80: 'Infant',
  0x2: 'Toddler',
  0x4: 'Child',
  0x8: 'Teen',
  0x10: 'Young adult',
  0x20: 'Adult',
  0x40: 'Elder',
};
export const MALE = 0x1000;
export const FEMALE = 0x2000;

export interface Modifier {
  key: string;
  amount: number;
}

export interface OutfitPart {
  id: string;
  bodyType: number;
}

export interface Outfit {
  category: number;
  parts: OutfitPart[];
}

export interface SaveSim {
  /** In a household the player created (not a premade family or townie). */
  custom: boolean;
  id: string;
  firstName: string;
  lastName: string;
  household: string;
  age: number;
  gender: number;
  /** 0/1 = human; larger values are pets. */
  species: number;
  skinTone: string;
  skinToneShift: number;
  sculpts: string[];
  faceModifiers: Modifier[];
  bodyModifiers: Modifier[];
  outfits: Outfit[];
  currentOutfitType: number;
  currentOutfitIndex: number;
}

export interface Household {
  id: string;
  name: string;
  /**
   * True for households a player made (in CAS or the Gallery). WHY this test:
   * the save stores who created each household (fields 20/21). EA's premade
   * families and the townies the game generates have no creator, so this
   * separates "my Sims" from everyone else in the world.
   */
  custom: boolean;
}

export interface SaveFile {
  name: string;
  sims: SaveSim[];
  households: Household[];
}

export async function readSave(source: ByteSource): Promise<SaveFile> {
  const pkg = await Package.open(source);
  const entry = pkg.find(SAVE_DATA);
  if (!entry) throw new Error(`${source.name} has no save data. Is it a Sims 4 .save file?`);
  const save = new Msg(await pkg.read(entry));
  const name = save.msg(2)?.str(9) || source.name;
  const households = save.msgs(5).map((h) => ({
    id: h.id(2),
    name: h.str(3),
    custom: h.uint(20) !== 0 || h.str(21) !== '',
  }));
  const custom = new Set(households.filter((h) => h.custom).map((h) => h.id));
  const sims = save.msgs(6).map((m) => ({ ...readSim(m), custom: custom.has(m.id(4)) }));
  return { name, sims, households };
}

function readModifiers(list: Msg[]): Modifier[] {
  return list.map((m) => ({ key: m.id(1), amount: m.float(2) }));
}

function readSim(m: Msg): Omit<SaveSim, 'custom'> {
  const facial = m.msg(18);
  const outfits = (m.msg(21)?.msgs(1) ?? []).map((o) => {
    const ids = o.msg(5)?.ids(1) ?? [];
    const bodyTypes = o.msg(7)?.uints(1) ?? [];
    return {
      category: o.uint(2),
      parts: ids.map((id, i) => ({ id, bodyType: bodyTypes[i] ?? 0 })),
    };
  });
  return {
    id: m.id(1),
    firstName: m.str(5),
    lastName: m.str(6),
    household: m.str(22),
    age: m.uint(8),
    gender: m.uint(7),
    species: m.uint(60),
    skinTone: m.id(10),
    skinToneShift: m.float(67),
    sculpts: facial?.varIds(1) ?? [],
    faceModifiers: readModifiers(facial?.msgs(2) ?? []),
    bodyModifiers: readModifiers(facial?.msgs(3) ?? []),
    outfits,
    currentOutfitType: m.uint(38),
    currentOutfitIndex: m.uint(39),
  };
}

export const simName = (s: SaveSim): string => `${s.firstName} ${s.lastName}`.trim() || 'Unnamed Sim';
export const ageName = (s: SaveSim): string => AGE[s.age] ?? 'Unknown age';
export const isHuman = (s: SaveSim): boolean => s.species <= 1;
