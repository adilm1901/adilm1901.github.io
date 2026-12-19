/**
 * Lash tech mode: place lash clusters along the Sim's upper lash lines.
 *
 * Placement is locked to the lash line: a click picks the nearest point on
 * either upper lid, and dragging a cluster only moves it up or down (its
 * "Height"). Sliders edit the selected cluster and are also the settings for
 * the next one placed; the main colour picker sets the colour of new lashes.
 */
import * as THREE from 'three';
import type { LashLine } from '../ripper/lashLine';
import type { HeadScene } from '../scene';
import { MAX_LASH_COLOURS } from './lashExport';
import { buildLashes, LASH_DEFAULTS, linePoint, type Lash, type LashPreset } from './lashGeometry';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Lift is ±1.5 mm; keep in step with LIFT_RANGE in lashGeometry. */
const LIFT_M = 0.0015;
const PICK_LINE_PX = 40;
const PICK_LASH_PX = 12;

type Settings = Omit<Lash, 'id' | 'side' | 't' | 'twin'>;
const SLIDERS: { id: string; key: 'length' | 'thickness' | 'angle' | 'curl' | 'lift'; fmt: (v: number) => string }[] = [
  { id: 'lashLength', key: 'length', fmt: (v) => `${Math.round(v * 9)} mm` },
  { id: 'lashThickness', key: 'thickness', fmt: (v) => `${Math.round(v * 100)}%` },
  { id: 'lashAngle', key: 'angle', fmt: (v) => `${v > 0 ? '+' : ''}${v}°` },
  { id: 'lashCurl', key: 'curl', fmt: (v) => `${Math.round(v * 100)}%` },
  { id: 'lashLift', key: 'lift', fmt: (v) => `${v > 0 ? '+' : ''}${(v * 1.5).toFixed(1)} mm` },
];

export class LashMode {
  active = false;
  lashes: Lash[] = [];
  private selected: Lash | null = null;
  private settings: Settings = { ...LASH_DEFAULTS };
  private nextId = 1;
  private line: LashLine | null = null;
  private group = new THREE.Group();
  private mesh: THREE.Mesh;
  private marker: THREE.Mesh;
  private drag: { lash: Lash; y: number; lift: number; pxPerLift: number } | null = null;

  private view: HeadScene;
  private canvas: HTMLCanvasElement;
  private colour: () => string;
  private mirror: () => boolean;
  /** Called whenever lashes change (e.g. to refresh the rail dot). */
  private changed: () => void;

  constructor(view: HeadScene, canvas: HTMLCanvasElement, colour: () => string, mirror: () => boolean, changed: () => void) {
    this.view = view;
    this.canvas = canvas;
    this.colour = colour;
    this.mirror = mirror;
    this.changed = changed;
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }));
    this.marker = new THREE.Mesh(new THREE.SphereGeometry(0.00045, 12, 8), new THREE.MeshBasicMaterial({ color: 0x22b3a3, depthTest: false }));
    this.marker.renderOrder = 10;
    // Lashes must never catch the paint brush's ray.
    this.mesh.raycast = () => {};
    this.marker.raycast = () => {};
    this.group.add(this.mesh, this.marker);
    this.bindUI();
    window.addEventListener('pointerdown', this.onDown, true);
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerup', () => (this.drag = null), true);
    window.addEventListener('keydown', (e) => {
      if (this.active && (e.key === 'Delete' || e.key === 'Backspace') && !(e.target instanceof HTMLInputElement && e.target.type === 'text')) this.remove();
    });
  }

  /** Whether the loaded head has lash lines (only uploaded Sims do). */
  get available(): boolean {
    return !!this.view.lashLine;
  }

  setActive(on: boolean): void {
    this.active = on;
    this.canvas.classList.toggle('lashing', on);
    this.sync(true);
    if (on) this.frameEyes();
  }

  /** Close-up on both lash lines (the generic Eyes view is framed for a whole-eye area). */
  private frameEyes(): void {
    const root = this.view.model;
    const L = this.view.lashLine;
    if (!root || !L?.left.length || !L.right.length) return void this.view.focus('eyes');
    root.updateMatrixWorld(true);
    const a = root.localToWorld(new THREE.Vector3(...L.left[L.left.length - 1].p));
    const b = root.localToWorld(new THREE.Vector3(...L.right[L.right.length - 1].p));
    // Lifted a touch so the toolbar under the view doesn't cover the lids.
    const mid = a.clone().add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, -0.03, 0));
    this.view.flyTo(mid, a.distanceTo(b) * 1.45);
  }

  /** Keep the mesh on the current model; a different head clears the lashes. */
  sync(force = false): void {
    let dirty = force;
    if (this.view.lashLine !== this.line) {
      this.line = this.view.lashLine;
      this.lashes = [];
      this.selected = null;
      dirty = true;
    }
    const root = this.view.model;
    if (root && this.group.parent !== root) {
      root.add(this.group);
      dirty = true;
    }
    if (dirty) this.rebuild();
  }

  private rebuild(): void {
    const g = new THREE.BufferGeometry();
    if (this.line && this.lashes.length) {
      const m = buildLashes(this.line, this.lashes, false);
      const cols = m.colours.map((c) => new THREE.Color(c).convertSRGBToLinear());
      g.setAttribute('position', new THREE.Float32BufferAttribute(m.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(m.normals, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(m.colourIndex.flatMap((i) => [cols[i].r, cols[i].g, cols[i].b]), 3));
      g.setIndex(m.indices);
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = g;
    const sel = this.selected && this.line ? this.basePoint(this.selected) : null;
    this.marker.visible = !!sel && this.active;
    if (sel) this.marker.position.set(...sel);
    $('lashCount').textContent = this.lashes.length ? `${this.lashes.length} cluster${this.lashes.length > 1 ? 's' : ''}` : 'Lash tech';
    $('lashHint').classList.toggle('warn', !this.available);
    $('lashHint').textContent = this.available
      ? 'Click along an upper lid to place a cluster. Drag a cluster up or down to move it. Mirror places a matching one on the other eye.'
      : 'Lash mode needs an uploaded Sim: use Load Sim so the app can find the eyelids.';
    this.changed();
  }

  private basePoint(l: Lash): [number, number, number] {
    const { at } = linePoint(this.line![l.side], l.t, false);
    return [at[0], at[1] + l.lift * LIFT_M, at[2]];
  }

  /** Screen position (CSS px) of a model-space point. */
  private screen(p: [number, number, number]): { x: number; y: number } {
    const v = this.group.localToWorld(new THREE.Vector3(...p)).project(this.view.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
  }

  private onDown = (e: PointerEvent): void => {
    // The colour dropper gets the click when it's armed (it recolours the selected cluster).
    if (!this.active || e.button !== 0 || e.target !== this.canvas || !this.line || this.canvas.classList.contains('dropping')) return;
    e.stopPropagation(); // never paint in lash mode
    e.preventDefault();
    const at = { x: e.clientX, y: e.clientY };
    const dist = (p: { x: number; y: number }) => Math.hypot(p.x - at.x, p.y - at.y);
    // An existing cluster under the pointer: select it and start a height drag.
    let hit: Lash | null = null;
    let best = PICK_LASH_PX;
    for (const l of this.lashes) {
      const d = dist(this.screen(this.basePoint(l)));
      if (d < best) (best = d), (hit = l);
    }
    if (!hit) {
      // Otherwise the nearest lash-line point on either eye.
      let pick: { side: 'left' | 'right'; t: number } | null = null;
      let near = PICK_LINE_PX;
      for (const side of ['left', 'right'] as const) {
        const pts = this.line[side];
        pts.forEach((p, i) => {
          const d = dist(this.screen(p.p));
          if (d < near) (near = d), (pick = { side, t: i / (pts.length - 1) });
        });
      }
      if (!pick) return;
      hit = this.add(pick);
      if (!hit) return;
    }
    this.selected = hit;
    this.loadSliders(hit);
    // Pixels per unit of lift, measured on screen at this cluster.
    const a = this.screen(this.basePoint({ ...hit, lift: 0 }));
    const b = this.screen(this.basePoint({ ...hit, lift: 1 }));
    this.drag = { lash: hit, y: e.clientY, lift: hit.lift, pxPerLift: Math.max(4, Math.hypot(b.x - a.x, b.y - a.y)) };
    this.rebuild();
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.drag) return;
    const d = this.drag;
    // Only up/down: the cluster stays at its point on the lash line.
    d.lash.lift = Math.max(-1, Math.min(1, d.lift - (e.clientY - d.y) / d.pxPerLift));
    this.twin(d.lash, (t) => (t.lift = d.lash.lift));
    this.loadSliders(d.lash);
    this.rebuild();
  };

  /** Whether one more colour fits in the export's colour strips. */
  private colourFits(c: string): boolean {
    const used = new Set(this.lashes.map((l) => l.color));
    if (used.has(c) || used.size < MAX_LASH_COLOURS) return true;
    $('lashHint').textContent = `One set of lashes can use up to ${MAX_LASH_COLOURS} colours: pick one you've used, or use Colour all.`;
    $('lashHint').classList.add('warn');
    return false;
  }

  private add(at: { side: 'left' | 'right'; t: number }): Lash | null {
    if (!this.colourFits(this.colour())) return null;
    const lash: Lash = { id: this.nextId++, ...at, ...this.settings, color: this.colour() };
    this.lashes.push(lash);
    if (this.mirror()) this.lashes.push({ ...lash, id: this.nextId++, side: at.side === 'left' ? 'right' : 'left', twin: lash.id });
    return lash;
  }

  /** The mirrored copy placed with `l` (edits made with Mirror on apply to both). */
  private twin(l: Lash, edit: (t: Lash) => void): void {
    if (!this.mirror()) return;
    const t = this.lashes.find((x) => x.twin === l.id || l.twin === x.id);
    if (t) edit(t);
  }

  private remove(): void {
    const s = this.selected;
    if (!s) return;
    const twinId = s.twin;
    this.lashes = this.lashes.filter((l) => l !== s && !(this.mirror() && (l.id === twinId || l.twin === s.id)));
    this.selected = null;
    this.rebuild();
  }

  /** Colour picked in the main picker: recolour the selected cluster (and use it for new ones). */
  colourChanged(hex: string): void {
    this.settings.color = hex;
    if (!this.active || !this.selected) return;
    const sel = this.selected;
    // Recolouring the last lash of a colour frees that colour, so the new one always fits.
    const frees = !this.lashes.some((l) => l !== sel && l.id !== sel.twin && l.twin !== sel.id && l.color === sel.color);
    if (!frees && !this.colourFits(hex)) return;
    sel.color = hex;
    this.twin(sel, (t) => (t.color = hex));
    this.rebuild();
  }

  private loadSliders(l: Settings): void {
    for (const s of SLIDERS) this.setSlider(s.id, l[s.key], s.fmt);
    document.querySelectorAll<HTMLButtonElement>('#lashPreset button').forEach((b) => b.classList.toggle('on', b.dataset.preset === l.preset));
  }

  private setSlider(id: string, v: number, fmt: (v: number) => string): void {
    const el = $<HTMLInputElement>(id);
    el.value = String(v);
    el.style.setProperty('--p', `${((v - +el.min) / (+el.max - +el.min)) * 100}%`);
    $(`${id}Out`).textContent = fmt(v);
  }

  private bindUI(): void {
    for (const s of SLIDERS) {
      const el = $<HTMLInputElement>(s.id);
      el.addEventListener('input', () => {
        const v = +el.value;
        this.setSlider(s.id, v, s.fmt);
        this.settings[s.key] = v;
        if (this.selected) {
          this.selected[s.key] = v;
          this.twin(this.selected, (t) => (t[s.key] = v));
          this.rebuild();
        }
      });
    }
    document.querySelectorAll<HTMLButtonElement>('#lashPreset button').forEach((b) => {
      b.onclick = () => {
        const p = b.dataset.preset as LashPreset;
        this.settings.preset = p;
        if (this.selected) {
          this.selected.preset = p;
          this.twin(this.selected, (t) => (t.preset = p));
        }
        this.loadSliders(this.selected ?? this.settings);
        this.rebuild();
      };
    });
    $('lashColourAll').onclick = () => {
      const c = this.colour();
      for (const l of this.lashes) l.color = c;
      this.rebuild();
    };
    $('lashDelete').onclick = () => this.remove();
    $('lashClear').onclick = () => {
      if (this.lashes.length && !confirm(`Remove all ${this.lashes.length} lash clusters?`)) return;
      this.lashes = [];
      this.selected = null;
      this.rebuild();
    };
    this.loadSliders(this.settings);
  }
}
