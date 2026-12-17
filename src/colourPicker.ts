/**
 * The colour mixer: a saturation/brightness square, a hue slider, a strip of
 * lighter and darker shades, and a hex box. Works in HSV because that's how
 * people think about "the same colour but darker / more muted".
 */
type HSV = { h: number; s: number; v: number };

export function hexToHsv(hex: string): HSV {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), d = max - Math.min(r, g, b);
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: HSV): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return '#' + [f(5), f(3), f(1)].map((c) => c.toString(16).padStart(2, '0')).join('');
}

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;
function normHex(s: string): string | null {
  const m = HEX.exec(s.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return '#' + h.toLowerCase();
}

export class ColourMixer {
  private hsv: HSV = { h: 0, s: 1, v: 1 };
  private sv: HTMLElement;
  private knob: HTMLElement;
  private hue: HTMLInputElement;
  private shades: HTMLElement;
  private hex: HTMLInputElement;
  private onPick: (hex: string) => void;

  /** `onPick` fires as the user mixes (live), with the new hex. */
  constructor(root: HTMLElement, onPick: (hex: string) => void) {
    this.onPick = onPick;
    this.sv = root.querySelector('.sv')!;
    this.knob = root.querySelector('.sv-knob')!;
    this.hue = root.querySelector('.hue-range')!;
    this.shades = root.querySelector('.shades')!;
    this.hex = root.querySelector('.hex-in')!;

    const drag = (e: PointerEvent) => {
      const r = this.sv.getBoundingClientRect();
      this.hsv.s = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
      this.hsv.v = 1 - Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
      this.emit();
    };
    this.sv.addEventListener('pointerdown', (e) => {
      drag(e);
      try {
        this.sv.setPointerCapture(e.pointerId); // keep dragging when the pointer leaves the square
      } catch {
        /* pointer already gone */
      }
      this.sv.onpointermove = drag;
    });
    this.sv.addEventListener('pointerup', () => (this.sv.onpointermove = null));
    this.hue.addEventListener('input', () => {
      this.hsv.h = +this.hue.value;
      this.emit();
    });
    this.hex.addEventListener('change', () => {
      const h = normHex(this.hex.value);
      if (h) {
        this.set(h);
        this.onPick(h);
      } else this.hex.value = hsvToHex(this.hsv);
    });
  }

  /** Show a colour chosen elsewhere (swatch, dropper) without firing onPick. */
  set(hex: string): void {
    const next = hexToHsv(hex);
    // Greys have no hue: keep the slider where it was rather than jumping to red.
    if (next.s === 0 || next.v === 0) next.h = this.hsv.h;
    this.hsv = next;
    this.draw(hex);
  }

  private emit(): void {
    const hex = hsvToHex(this.hsv);
    this.draw(hex);
    this.onPick(hex);
  }

  private draw(hex: string): void {
    const { h, s, v } = this.hsv;
    this.sv.style.setProperty('--hue', `hsl(${h} 100% 50%)`);
    this.knob.style.left = `${s * 100}%`;
    this.knob.style.top = `${(1 - v) * 100}%`;
    this.knob.style.background = hex;
    this.hue.value = String(Math.round(h));
    this.hex.value = hex.toUpperCase();
    // Nine steps from a pale tint to a deep shade of the same hue: the
    // "gradient" makeup usually needs (a lighter highlight, a darker crease).
    const steps = [
      { s: s * 0.25, v: Math.min(1, v + (1 - v) * 0.85) },
      { s: s * 0.45, v: Math.min(1, v + (1 - v) * 0.6) },
      { s: s * 0.65, v: Math.min(1, v + (1 - v) * 0.4) },
      { s: s * 0.85, v: Math.min(1, v + (1 - v) * 0.2) },
      { s, v },
      { s: Math.min(1, s * 1.05), v: v * 0.82 },
      { s: Math.min(1, s * 1.1), v: v * 0.64 },
      { s: Math.min(1, s * 1.15), v: v * 0.46 },
      { s: Math.min(1, s * 1.2), v: v * 0.28 },
    ];
    this.shades.replaceChildren(
      ...steps.map((st, i) => {
        const c = hsvToHex({ h, ...st });
        const b = document.createElement('button');
        b.className = 'shade';
        b.classList.toggle('on', i === 4);
        b.style.background = c;
        b.title = c.toUpperCase();
        b.onclick = () => {
          this.set(c);
          this.onPick(c);
        };
        return b;
      }),
    );
  }
}
