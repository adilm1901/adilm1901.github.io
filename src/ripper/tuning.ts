/**
 * CAS slider tuning: how strongly the game applies each face slider.
 *
 * WHY: the save stores a slider's raw amount, but the game multiplies it by a
 * per-age "Scale" from Client_CASModifierTuning before morphing. Skipping it
 * makes some sliders too strong or too weak.
 *
 * Where it lives: modern installs pack all tuning into one "combined tuning"
 * resource (0x62E94D38) in Data/Simulation. It's XML, but deduplicated: any
 * element can carry an id (x="123") and later be reused with <r x="123"/>.
 * We index every id once, then resolve references only for the few blocks we
 * read. CC sliders normally ship no tuning, so they get the default scale of 1,
 * which is also what the game does.
 */
import { fnv64 } from './bytes';
import { AGE } from './save';

export const COMBINED_TUNING = 0x62e94d38;

type Node = string | Node[] | { [k: string]: Node };

/** One tuning entry: which Sims it covers and each slider's scale (by FNV-64 of its name). */
export interface ModifierTuning {
  name: string;
  ages: string[];
  genders: string[];
  scales: Map<string, number>;
}

const TAG = /<([TULVEr])((?:\s+[\w]+="[^"]*")*)\s*(\/?)>/g;
const ATTR = /(\w+)="([^"]*)"/g;

function attrs(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(ATTR)) out[m[1]] = m[2];
  return out;
}

function unescape(s: string): string {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

class Combined {
  private ids = new Map<string, number>();
  private text: string;
  constructor(text: string) {
    this.text = text;
    TAG.lastIndex = 0;
    for (const m of text.matchAll(TAG)) {
      if (m[1] === 'r') continue;
      const x = /\sx="(\d+)"/.exec(m[2]);
      if (x) this.ids.set(x[1], m.index!);
    }
  }

  /** Parse the element starting at `pos`; returns its value and where it ends. */
  parse(pos: number): { name?: string; value: Node; end: number } {
    TAG.lastIndex = pos;
    const m = TAG.exec(this.text)!;
    const a = attrs(m[2]);
    const tag = m[1];
    let end = TAG.lastIndex;
    if (tag === 'r') return { name: a.n, value: this.resolve(a.x), end };
    if (m[3]) return { name: a.n, value: tag === 'L' ? [] : tag === 'U' ? {} : '', end };
    if (tag === 'T' || tag === 'E') {
      const close = this.text.indexOf('</', end);
      return { name: a.n, value: unescape(this.text.slice(end, close)), end: this.text.indexOf('>', close) + 1 };
    }
    const kids: { name?: string; value: Node }[] = [];
    for (;;) {
      const next = this.text.indexOf('<', end);
      if (this.text.startsWith('</', next)) {
        end = this.text.indexOf('>', next) + 1;
        break;
      }
      const k = this.parse(next);
      kids.push(k);
      end = k.end;
    }
    if (tag === 'L') return { name: a.n, value: kids.map((k) => k.value), end };
    const obj: { [k: string]: Node } = {};
    if (tag === 'V' && a.t) obj.$variant = a.t;
    for (const k of kids) if (k.name) obj[k.name] = k.value;
    return { name: a.n, value: obj, end };
  }

  resolve(id: string): Node {
    const at = this.ids.get(id);
    return at === undefined ? '' : this.parse(at).value;
  }

  /** Every top-level instance (<I …>) whose class matches. */
  *instances(cls: string): Generator<{ name: string; fields: { [k: string]: Node } }> {
    const open = `<I c="${cls}"`;
    for (let i = this.text.indexOf(open); i >= 0; i = this.text.indexOf(open, i + 1)) {
      const head = this.text.slice(i, this.text.indexOf('>', i));
      const name = attrs(head).n ?? '';
      const fields: { [k: string]: Node } = {};
      let pos = this.text.indexOf('>', i) + 1;
      for (;;) {
        const next = this.text.indexOf('<', pos);
        if (this.text.startsWith('</I>', next)) break;
        const k = this.parse(next);
        if (k.name) fields[k.name] = k.value;
        pos = k.end;
      }
      yield { name, fields };
    }
  }
}

const strs = (n: Node | undefined): string[] => (Array.isArray(n) ? n.filter((x): x is string => typeof x === 'string') : []);

/** Read slider tuning from combined-tuning resources (later ones override earlier ones by name). */
export function parseModifierTuning(resources: Uint8Array[]): ModifierTuning[] {
  const byName = new Map<string, ModifierTuning>();
  for (const data of resources) {
    const text = new TextDecoder('utf-8').decode(data);
    if (!text.includes('Client_CASModifierTuning')) continue;
    const c = new Combined(text);
    for (const inst of c.instances('Client_CASModifierTuning')) {
      const scales = new Map<string, number>();
      for (const m of (inst.fields.Modifiers as Node[] | undefined) ?? []) {
        if (typeof m !== 'object' || Array.isArray(m)) continue;
        const name = m.ModifierName;
        const scale = m.Scale;
        if (typeof name === 'string' && typeof scale === 'string' && scale !== '') scales.set(fnv64(name), parseFloat(scale));
      }
      byName.set(inst.name, { name: inst.name, ages: strs(inst.fields.Ages), genders: strs(inst.fields.Genders), scales });
    }
  }
  return [...byName.values()];
}

const AGE_TUNING: Record<string, string> = {
  Infant: 'INFANT',
  Toddler: 'TODDLER',
  Child: 'CHILD',
  Teen: 'TEEN',
  'Young adult': 'YOUNGADULT',
  Adult: 'ADULT',
  Elder: 'ELDER',
};

/** The tuning that applies to a Sim: the most specific entry covering their age and gender. */
export function tuningFor(all: ModifierTuning[], age: number, gender: number): ModifierTuning | undefined {
  const a = AGE_TUNING[AGE[age] ?? ''];
  const g = gender & 0x2000 ? 'FEMALE' : 'MALE';
  const fits = all.filter((t) => t.ages.includes(a) && (!t.genders.length || t.genders.includes(g)));
  // Prefer entries limited to fewer ages/genders (e.g. "YoungAdultMale" over "YoungAdult").
  fits.sort((x, y) => x.ages.length + (x.genders.length || 9) - (y.ages.length + (y.genders.length || 9)));
  return fits[0];
}
