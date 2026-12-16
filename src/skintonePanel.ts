/**
 * The Skintone card: CAS-style undertone tabs, every swatch, and the
 * brightness slider.
 *
 * WHY a catalogue that can change: before you upload a Sim we only know the
 * base game's swatches (bundled as colour metadata in data/skintones.json, no
 * textures). After an upload we read every TONE from your game *and* CC, so CC
 * skintones show up too, and picking one rebuilds the real skin from the game's
 * textures.
 */
import BUILTIN from './data/skintones.json';
import type { ToneGroup, ToneSwatch } from './ripper/tones';

const GROUPS: { id: ToneGroup; label: string }[] = [
  { id: 'warm', label: 'Warm' },
  { id: 'neutral', label: 'Neutral' },
  { id: 'cool', label: 'Cool' },
  { id: 'misc', label: 'Misc' },
];

export interface SkintonePick {
  tone: ToneSwatch;
  shift: number;
}

export class SkintonePanel {
  private tones: ToneSwatch[] = BUILTIN as ToneSwatch[];
  private group: ToneGroup = 'warm';
  private selected: ToneSwatch | null = null;
  private shift = 0;
  /** The uploaded Sim's own tone and brightness (for the ★ badge and "reset"). */
  private simTone: { id: string; shift: number } | null = null;

  private readonly tabs = document.getElementById('toneTabs')!;
  private readonly grid = document.getElementById('skins')!;
  private readonly slider = document.getElementById('toneShift') as HTMLInputElement;
  private readonly out = document.getElementById('toneShiftOut') as HTMLOutputElement;
  private readonly reset = document.getElementById('toneReset') as HTMLButtonElement;
  private readonly label = document.getElementById('toneLabel')!;

  private readonly onPick: (pick: SkintonePick) => void;

  constructor(onPick: (pick: SkintonePick) => void) {
    this.onPick = onPick;
    this.slider.oninput = () => {
      this.shift = Number(this.slider.value);
      this.showShift();
      if (this.selected) this.onPick({ tone: this.selected, shift: this.shift });
    };
    this.reset.onclick = () => {
      if (!this.simTone) return;
      const t = this.tones.find((x) => x.id === this.simTone!.id);
      if (t) this.choose(t, this.simTone.shift, true);
    };
    this.render();
  }

  /** Swap in a new catalogue (after an upload: your game + CC). */
  setCatalogue(tones: ToneSwatch[]): void {
    this.tones = tones.length ? tones : (BUILTIN as ToneSwatch[]);
    this.render();
  }

  /** Back to the built-in base-game swatches (no Sim uploaded). */
  useBuiltin(): void {
    this.simTone = null;
    this.setCatalogue([]);
  }

  /** Show the uploaded Sim's own tone and brightness, without triggering a rebuild. */
  showSim(id: string, shift: number): void {
    this.simTone = { id, shift };
    const t = this.tones.find((x) => x.id === id);
    if (t) this.choose(t, shift, false);
    else this.render();
  }

  get current(): SkintonePick | null {
    return this.selected ? { tone: this.selected, shift: this.shift } : null;
  }

  private choose(t: ToneSwatch, shift: number, notify: boolean): void {
    this.selected = t;
    this.group = t.group;
    this.shift = Math.min(t.slider.high, Math.max(t.slider.low, shift));
    this.render();
    if (notify) this.onPick({ tone: t, shift: this.shift });
  }

  private showShift(): void {
    const v = this.shift;
    this.out.value = `${v > 0 ? '+' : ''}${v.toFixed(3)}`;
  }

  private render(): void {
    // Tabs, with counts so empty groups are obvious.
    this.tabs.replaceChildren(
      ...GROUPS.map((gr) => {
        const b = document.createElement('button');
        const n = this.tones.filter((t) => t.group === gr.id).length;
        b.textContent = `${gr.label} ${n}`;
        b.setAttribute('role', 'tab');
        b.className = gr.id === this.group ? 'on' : '';
        b.setAttribute('aria-selected', String(gr.id === this.group));
        b.onclick = () => {
          this.group = gr.id;
          this.render();
        };
        return b;
      }),
    );

    // Swatches, light to dark within CAS order.
    const list = this.tones.filter((t) => t.group === this.group);
    this.grid.replaceChildren(
      ...list.map((t) => {
        const b = document.createElement('button');
        b.className = 'skin';
        b.style.background = t.swatch;
        b.classList.toggle('on', t.id === this.selected?.id);
        b.title = `${t.swatch}${t.cc ? ` · CC: ${t.source?.replace(/^CC: /, '')}` : ''}${t.id === this.simTone?.id ? ' · your Sim' : ''}`;
        if (t.id === this.simTone?.id || t.cc) {
          const badge = document.createElement('span');
          badge.className = 'ref';
          badge.textContent = t.id === this.simTone?.id ? '★' : 'CC';
          if (t.cc && t.id !== this.simTone?.id) badge.classList.add('cc');
          b.append(badge);
        }
        b.onclick = () => this.choose(t, this.selected?.id === t.id ? this.shift : 0, true);
        return b;
      }),
    );

    // Brightness slider uses the selected tone's own range.
    const r = this.selected?.slider ?? { low: -0.05, high: 0.05, step: 0.005 };
    this.slider.min = String(r.low);
    this.slider.max = String(r.high);
    this.slider.step = String(r.step || 0.005);
    this.slider.value = String(this.shift);
    this.slider.disabled = !this.selected;
    this.showShift();

    const t = this.selected;
    this.label.textContent = t ? `${t.cc ? 'CC' : 'Base game'} · ${t.swatch}` : 'Pick a skintone';
    this.reset.hidden = !this.simTone || (t?.id === this.simTone.id && Math.abs(this.shift - this.simTone.shift) < 1e-6);
  }
}
