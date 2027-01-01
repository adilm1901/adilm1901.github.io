/**
 * Lash tech mode: lash clusters along the Sim's upper and lower lash lines.
 *
 * Three modes for the left button (a click; dragging always moves the view):
 *  - Place: a see-through cluster shows where the next one goes. It's always
 *    on the lash line of the row picked in the panel (upper or lower lid).
 *  - Adjust: click a cluster, then the sliders and colours change that one.
 *  - Remove: the cluster under the pointer turns red; click deletes it.
 * With Mirror on, all three act on the matching cluster on the other eye too.
 *
 * Lashes are shown as the painted sheets that get exported (lashSheet.ts),
 * shaped the way the game will shape them on this Sim. A sheet has one curl,
 * so the Curl slider belongs to the row.
 */
import * as THREE from 'three';
import { ICONS } from '../icons';
import type { LashLine } from '../ripper/lashLine';
import { HELPER_LAYER, type HeadScene } from '../scene';
import { LASH_DEFAULTS, lidOf, linePoint, type Lash, type LashPreset, type LashRow } from './lashGeometry';
import { buildSheets, hairLines, sheetPreview, type PaintOptions } from './lashSheet';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** How close (screen px) the pointer must be to the lash line, or to a lash. */
const PICK_LINE_PX = 55;
const PICK_LASH_PX = 9;
/** Moving further than this between press and release is a drag, not a click. */
const CLICK_PX = 4;
const MAX_ROWS = 6;
/** Lower lashes are shorter: where the Length slider starts for them. */
const LOWER_LENGTH = 0.6;
/** What a freshly loaded head starts with. */
const startRows = (line: LashLine | null): LashRow[] => [{ id: 1, height: 0 }, ...(line?.lower ? [{ id: 2, height: 0, lid: 'lower' as const }] : [])];
const MAX_HEIGHT = 6;

type Mode = 'place' | 'adjust' | 'remove';
type Settings = Omit<Lash, 'id' | 'side' | 't' | 'twin' | 'row'>;
type XY = { x: number; y: number };
type Spot = { side: 'left' | 'right'; t: number };
interface State {
  lashes: Lash[];
  rows: LashRow[];
  row: number;
}

const HINTS: Record<Mode, string> = {
  place: 'Pick an Upper or Lower row, hover near that lid to preview, click to place. Lashes always sit on the lash line.',
  adjust: 'Click a cluster, then change it with the sliders and colours.',
  remove: 'Hover a cluster to highlight it, click to delete it. Undo brings it back.',
};

const SLIDERS: { id: string; key: 'length' | 'thickness' | 'angle' | 'curl'; fmt: (v: number) => string }[] = [
  { id: 'lashLength', key: 'length', fmt: (v) => `${(v * 9).toFixed(1)} mm` },
  { id: 'lashThickness', key: 'thickness', fmt: (v) => `${Math.round(v * 100)}%` },
  { id: 'lashAngle', key: 'angle', fmt: (v) => `${v > 0 ? '+' : ''}${v}°` },
  { id: 'lashCurl', key: 'curl', fmt: (v) => `${Math.round(v * 100)}%` },
];

/** A see-through material for painted sheets, seen from both sides. */
const sheetMaterial = (opacity = 1) => new THREE.MeshStandardMaterial({ roughness: 0.55, metalness: 0, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });

const other = (side: 'left' | 'right') => (side === 'left' ? 'right' : 'left');

/** Distance from `p` to the segment a–b, and how far along it (0..1) the nearest spot is. */
function toSegment(p: XY, a: XY, b: XY): { d: number; k: number } {
  const dx = b.x - a.x, dy = b.y - a.y;
  const k = Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return { d: Math.hypot(p.x - a.x - dx * k, p.y - a.y - dy * k), k };
}

export class LashMode {
  active = false;
  lashes: Lash[] = [];
  rows: LashRow[] = startRows(null);
  private row = 1;
  private mode: Mode = 'place';
  private selected: number | null = null;
  /** Cluster under the pointer (Adjust and Remove). */
  private hot: number | null = null;
  /** Where the next cluster would go (Place). */
  private spot: Spot | null = null;
  /** What the next cluster gets. Only the length (and a row's curl) differs between lids. */
  private defaults = { upper: { ...LASH_DEFAULTS } as Settings, lower: { ...LASH_DEFAULTS, length: LOWER_LENGTH } as Settings };
  private nextId = 3;
  private line: LashLine | null = null;

  private pointer: XY | null = null;
  private press: XY | null = null;
  private hoverKey = '';
  private past: State[] = [];
  private future: State[] = [];
  private lastEdit = { key: '', at: 0 };

  private group = new THREE.Group();
  private mesh = new THREE.Mesh(new THREE.BufferGeometry(), sheetMaterial());
  /** Centre lines of the shown lashes, to match the pointer against. */
  private hairs: ReturnType<typeof hairLines> = [];
  /** Placement preview, and the coloured overlay on a hovered or selected cluster. */
  private ghost = new THREE.Mesh(new THREE.BufferGeometry(), sheetMaterial(0.6));
  private glow = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }));
  private dots = [0, 1].map(() => new THREE.Mesh(new THREE.SphereGeometry(0.0004, 12, 8), new THREE.MeshBasicMaterial({ color: 0x56657a, depthTest: false, transparent: true })));
  private raycaster = new THREE.Raycaster();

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
    this.glow.renderOrder = 5; // same shape as the lash, so draw it after
    for (const m of [this.mesh, this.ghost, this.glow, ...this.dots]) {
      m.raycast = () => {}; // never catch the paint brush's ray
      m.frustumCulled = false;
      this.group.add(m);
      if (m !== this.mesh) m.layers.set(HELPER_LAYER); // not in export thumbnails
    }
    this.bindUI();
    window.addEventListener('pointerdown', this.onDown, true);
    window.addEventListener('pointermove', this.onMove, true);
    window.addEventListener('pointerup', this.onUp, true);
    window.addEventListener('pointercancel', () => (this.press = null), true);
    canvas.addEventListener('pointerleave', () => (this.pointer = null));
    window.addEventListener('keydown', (e) => {
      if (!this.active || (e.key !== 'Delete' && e.key !== 'Backspace') || document.querySelector('dialog[open]')) return;
      if (e.target instanceof HTMLInputElement && e.target.type === 'text') return;
      if (this.selected !== null) this.remove(this.selected);
    });
  }

  private get settings(): Settings {
    return this.defaults[this.rowOf(this.row).lid ?? 'upper'];
  }

  /** Whether the loaded head has lash lines (the practice head and uploaded Sims do). */
  get available(): boolean {
    return !!this.view.lashLine;
  }

  setActive(on: boolean): void {
    this.active = on;
    this.canvas.classList.toggle('lashing', on);
    this.sync(true);
    if (on) this.frameEyes();
  }

  private setMode(mode: Mode): void {
    this.mode = mode;
    this.selected = null;
    this.hoverKey = '';
    document.querySelectorAll<HTMLButtonElement>('#lashMode button').forEach((b) => b.classList.toggle('on', b.dataset.mode === mode));
    this.loadSliders(this.settings);
    this.rebuild();
  }

  /** Close-up on both lash lines (the generic Eyes view is framed for a whole-eye area). */
  frameEyes(): void {
    const root = this.view.model;
    const L = this.view.lashLine;
    if (!root || !L?.left.length || !L.right.length) return void this.view.focus('eyes');
    root.updateMatrixWorld(true);
    const a = root.localToWorld(new THREE.Vector3(...L.left[L.left.length - 1].p));
    const b = root.localToWorld(new THREE.Vector3(...L.right[L.right.length - 1].p));
    // Lifted a touch so the toolbar under the view doesn't cover the lids.
    const mid = a.clone().add(b).multiplyScalar(0.5).add(new THREE.Vector3(0, -0.03, 0));
    // Far enough back that both eyes fit side to side, whatever shape the window is.
    const cam = this.view.camera;
    const perMetre = (2 * Math.tan(THREE.MathUtils.degToRad(cam.fov / 2)) * cam.aspect) / cam.zoom;
    const width = a.distanceTo(b);
    this.view.flyTo(mid, a.z - mid.z + Math.max(width * 1.2, (width * 1.3) / perMetre));
  }

/** Once per frame: follow the loaded model (lashes carry over to a different head) and the pointer. */
  sync(force = false): void {
    let dirty = force;
    if (this.view.lashLine !== this.line) {
      this.line = this.view.lashLine;
      // Lashes are placed by how far along the lid they are, so they fit any head:
      // keep them, e.g. from the practice head onto your own Sim.
      if (this.lashes.length && this.line) {
        if (!this.line.lower) {
          this.rows = this.rows.filter((r) => r.lid !== 'lower');
          this.lashes = this.lashes.filter((l) => this.rows.some((r) => r.id === l.row));
        }
      } else if (!this.lashes.length) this.rows = startRows(this.line);
      this.row = this.rows[0]?.id ?? 1;
      this.selected = null;
      this.past = [];
      this.future = [];
      dirty = true;
    }
    const root = this.view.model;
    if (root && this.group.parent !== root) {
      root.add(this.group);
      dirty = true;
    }
    if (dirty) this.rebuild();
    this.hover();
  }

  // ---- Undo ---------------------------------------------------------------------------
  /** Call before a change. Quick repeats with the same `key` (a slider drag) count as one step. */
  private checkpoint(key = ''): void {
    const now = performance.now();
    const same = key !== '' && key === this.lastEdit.key && now - this.lastEdit.at < 800;
    this.lastEdit = { key, at: now };
    if (same) return;
    this.past.push(this.state());
    if (this.past.length > 100) this.past.shift();
    this.future = [];
  }
  private state(): State {
    return structuredClone({ lashes: this.lashes, rows: this.rows, row: this.row });
  }
  private travel(from: State[], to: State[]): void {
    const s = from.pop();
    if (!s) return;
    to.push(this.state());
    Object.assign(this, s);
    this.lastEdit.key = '';
    if (!this.lashes.some((l) => l.id === this.selected)) this.selected = null;
    this.loadSliders(this.current() ?? this.settings);
    this.rebuild();
  }
  undo(): void {
    this.travel(this.past, this.future);
  }
  redo(): void {
    this.travel(this.future, this.past);
  }

  // ---- Drawing ------------------------------------------------------------------------
  /** Show `lashes` on a mesh; with `opts.only`, just those, on the sheets that fit them all. */
  private fill(mesh: THREE.Mesh, lashes: Lash[], opts: PaintOptions = {}): void {
    const g = new THREE.BufferGeometry();
    const m = mesh.material as THREE.MeshStandardMaterial | THREE.MeshBasicMaterial;
    const show = !!this.line && lashes.length > 0 && opts.only?.length !== 0;
    if (show) {
      const built = buildSheets(this.line!, lashes, this.rows, opts);
      const p = sheetPreview(built);
      g.setAttribute('position', new THREE.Float32BufferAttribute(p.positions, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(p.normals, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(p.uvs, 2));
      g.setIndex(p.indices);
      const { width, height, rgba } = built.image;
      // Empty pixels take the lashes' colour, or their edges would blend towards black.
      const edge = new THREE.Color(opts.colour ?? (opts.only ?? lashes)[0].color).getHex();
      for (let i = 0; i < rgba.length; i += 4) if (!rgba[i + 3]) (rgba[i] = edge >> 16), (rgba[i + 1] = (edge >> 8) & 255), (rgba[i + 2] = edge & 255);
      const t = new THREE.DataTexture(rgba, width, height);
      t.colorSpace = THREE.SRGBColorSpace;
      t.magFilter = THREE.LinearFilter;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.generateMipmaps = true;
      t.anisotropy = 8;
      t.needsUpdate = true;
      m.map?.dispose();
      if (!m.map) m.needsUpdate = true;
      m.map = t;
      if (mesh === this.mesh) this.hairs = hairLines(built);
    } else if (mesh === this.mesh) this.hairs = [];
    mesh.visible = show;
    mesh.geometry.dispose();
    mesh.geometry = g;
  }

  private rebuild(): void {
    this.fill(this.mesh, this.lashes);
    this.hoverKey = ''; // the pointer may now be over something else
    this.drawHelpers();
    this.renderRows();
    const n = this.lashes.length;
    $('lashCount').textContent = n ? `${n} cluster${n > 1 ? 's' : ''}` : 'Lash tech';
    $('lashHint').classList.toggle('warn', !this.available);
    $('lashHint').textContent = this.available ? HINTS[this.mode] + (this.line?.lower ? '' : ' For lower lashes, upload this Sim again.') : 'This mesh file has no eyelid data. Lashes work on the practice head, or on a Sim loaded with Load Sim.';
    this.changed();
  }

  /** The preview, the highlight and the root dots. */
  private drawHelpers(): void {
    const ghosts: Lash[] = [];
    if (this.active && this.spot && this.mode === 'place') {
      const g: Lash = { ...this.settings, ...this.spot, id: 0, row: this.row, color: this.colour() };
      ghosts.push(g);
      if (this.mirror()) ghosts.push({ ...g, side: other(g.side) });
    }
    this.fill(this.ghost, [...this.lashes, ...ghosts], { only: ghosts });
    const lit = this.active ? this.pair(this.hot ?? this.selected) : [];
    this.fill(this.glow, this.lashes, { only: lit, colour: this.mode === 'remove' ? '#ff3b5c' : '#22b3a3' });
    this.dots.forEach((dot, i) => {
      const l = ghosts[i];
      dot.visible = !!l;
      if (l) dot.position.set(...this.spotAt(l.side, l.t)!);
    });
    this.canvas.classList.toggle('lash-hot', ghosts.length > 0 || this.hot !== null);
  }

  // ---- Pointer ------------------------------------------------------------------------
  /** A spot on the selected row's lash line, on this Sim. */
  private spotAt(side: 'left' | 'right', t: number): [number, number, number] | null {
    const row = this.rowOf(this.row);
    const lid = lidOf(this.line!, row);
    return lid && linePoint(lid.lines[side], t, row.height, false, lid.dir).at;
  }
  private rowOf(id: number): LashRow {
    return this.rows.find((r) => r.id === id) ?? this.rows[0];
  }
  private current(): Lash | null {
    return this.lashes.find((l) => l.id === this.selected) ?? null;
  }
  /** A cluster and, with Mirror on, its copy on the other eye. */
  private pair(id: number | null): Lash[] {
    const l = this.lashes.find((x) => x.id === id);
    if (!l) return [];
    const twin = this.mirror() ? this.lashes.find((x) => x.twin === l.id || x.id === l.twin) : undefined;
    return twin ? [l, twin] : [l];
  }

  /** Model space → screen (client px). */
  private toScreen(): (p: readonly number[]) => XY {
    const r = this.canvas.getBoundingClientRect();
    this.group.updateWorldMatrix(true, false);
    const m = new THREE.Matrix4().multiplyMatrices(this.view.camera.projectionMatrix, this.view.camera.matrixWorldInverse).multiply(this.group.matrixWorld);
    const v = new THREE.Vector3();
    return (p) => {
      v.set(p[0], p[1], p[2]).applyMatrix4(m);
      return { x: r.left + ((v.x + 1) / 2) * r.width, y: r.top + ((1 - v.y) / 2) * r.height };
    };
  }

  /** False if the head is in the way (e.g. the far eye in a side view). */
  private inView(p: readonly number[]): boolean {
    const at = this.group.localToWorld(new THREE.Vector3(p[0], p[1], p[2]));
    const eye = this.view.camera.position;
    this.raycaster.set(eye, at.clone().sub(eye).normalize());
    const hit = this.raycaster.intersectObject(this.view.head, true).find((h) => h.object.visible);
    return !hit || hit.distance > at.distanceTo(eye) - 0.04;
  }

  /** The lash-line spot nearest the pointer, if it's close. */
  private nearestSpot(p: XY): Spot | null {
    const toScreen = this.toScreen();
    const found: { d: number; spot: Spot }[] = [];
    const lid = lidOf(this.line!, this.rowOf(this.row));
    if (!lid) return null;
    for (const side of ['left', 'right'] as const) {
      const pts = lid.lines[side];
      const n = pts.length - 1;
      const px = pts.map((_, i) => toScreen(this.spotAt(side, i / n)!));
      let best = { d: Infinity, t: 0 };
      for (let i = 0; i < n; i++) {
        const { d, k } = toSegment(p, px[i], px[i + 1]);
        if (d < best.d) best = { d, t: (i + k) / n };
      }
      if (best.d < PICK_LINE_PX) found.push({ d: best.d, spot: { side, t: best.t } });
    }
    found.sort((a, b) => a.d - b.d);
    return found.find(({ spot }) => this.inView(this.spotAt(spot.side, spot.t)!))?.spot ?? null;
  }

  /** The cluster whose strands pass nearest the pointer, if they're close. */
  private nearestLash(p: XY): Lash | null {
    const toScreen = this.toScreen();
    const found: { d: number; centre: number; lash: Lash; root: readonly number[] }[] = [];
    for (const { lash, centre: line, widths } of this.hairs) {
      let d = Infinity; // to the hair's edge (0 = on it)
      let centre = Infinity;
      const px = line.map(toScreen);
      const across = toScreen([line[0][0] + 0.001, line[0][1], line[0][2]]);
      const perMetre = Math.hypot(across.x - px[0].x, across.y - px[0].y) * 1000;
      for (let i = 1; i < px.length; i++) {
        const near = toSegment(p, px[i - 1], px[i]).d;
        d = Math.min(d, Math.max(0, near - (widths[i - 1] * perMetre) / 2));
        centre = Math.min(centre, near);
      }
      if (d < PICK_LASH_PX) found.push({ d, centre, lash, root: line[0] });
    }
    found.sort((a, b) => a.d - b.d || a.centre - b.centre);
    return found.find((f) => this.inView(f.root))?.lash ?? null;
  }

  /** Work out what's under the pointer, only when it, the camera or the lashes changed. */
  private hover(): void {
    // While a button is down the view is moving; the dropper needs the plain colours.
    const p = this.active && this.line && !this.press && !this.canvas.classList.contains('dropping') ? this.pointer : null;
    const key = p ? [p.x, p.y, this.mode, this.row, this.mirror(), this.colour(), ...this.view.camera.matrixWorld.elements.map((e) => e.toFixed(4))].join() : 'none';
    if (key === this.hoverKey) return;
    this.spot = p && this.mode === 'place' ? this.nearestSpot(p) : null;
    this.hot = p && this.mode !== 'place' ? (this.nearestLash(p)?.id ?? null) : null;
    this.drawHelpers();
    this.hoverKey = key;
  }

  private onMove = (e: PointerEvent): void => {
    if (e.target === this.canvas) this.pointer = { x: e.clientX, y: e.clientY };
  };

  private onDown = (e: PointerEvent): void => {
    // The colour dropper gets the click when it's armed. The camera gets every press: see onUp.
    if (!this.active || e.target !== this.canvas || this.canvas.classList.contains('dropping')) return;
    this.pointer = { x: e.clientX, y: e.clientY };
    if (e.button === 0) {
      this.press = null;
      this.hover();
    }
    this.press = { x: e.clientX, y: e.clientY };
  };

  /** A press that didn't move is a click: act on what was previewed or highlighted. */
  private onUp = (e: PointerEvent): void => {
    const from = this.press;
    this.press = null;
    if (!from || !this.active || !this.line || e.button !== 0) return;
    if (Math.hypot(e.clientX - from.x, e.clientY - from.y) > CLICK_PX) return;
    if (this.mode === 'place') {
      const spot = this.nearestSpot(from);
      if (spot) this.add(spot);
      return;
    }
    const lash = this.nearestLash(from);
    if (this.mode === 'remove') {
      if (lash) this.remove(lash.id);
      return;
    }
    this.selected = lash?.id ?? null;
    this.loadSliders(lash ?? this.settings);
    this.rebuild();
  };

  // ---- Editing ------------------------------------------------------------------------
  private add(at: Spot): void {
    const color = this.colour();
    this.checkpoint();
    const lash: Lash = { ...this.settings, ...at, id: this.nextId++, row: this.row, color };
    this.rowOf(this.row).curl ??= lash.curl;
    this.lashes.push(lash);
    if (this.mirror()) this.lashes.push({ ...lash, id: this.nextId++, side: other(at.side), twin: lash.id });
    this.rebuild();
  }

  private remove(id: number): void {
    const gone = this.pair(id);
    if (!gone.length) return;
    this.checkpoint();
    this.lashes = this.lashes.filter((l) => !gone.includes(l));
    this.selected = null;
    this.hot = null;
    this.rebuild();
  }

  /** A slider, preset or colour change: to the selected cluster in Adjust, else to the next one placed. */
  private apply(change: Partial<Settings>): void {
    const sel = this.pair(this.selected);
    if (change.curl !== undefined) {
      // One sheet, one curl: it goes to the whole row.
      const row = this.rowOf(sel[0]?.row ?? this.row);
      this.checkpoint(`curl${row.id}`);
      row.curl = change.curl;
      for (const l of this.lashes) if (l.row === row.id) l.curl = change.curl;
      this.settings.curl = change.curl;
      this.rebuild();
    } else if (!sel.length) for (const d of change.length !== undefined ? [this.settings] : Object.values(this.defaults)) Object.assign(d, change);
    else {
      this.checkpoint(`${this.selected}:${Object.keys(change).join()}`);
      for (const l of sel) Object.assign(l, change);
      this.rebuild();
    }
    this.hoverKey = '';
    this.loadSliders(this.current() ?? this.settings);
  }

  /** Colour picked in the main picker. */
  colourChanged(hex: string): void {
    const sel = this.pair(this.selected);
    if (this.active && sel.length) this.apply({ color: hex });
  }

  // ---- Panel --------------------------------------------------------------------------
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

  private pickRow(id: number): void {
    this.row = id;
    this.settings.curl = this.rowOf(id).curl ?? this.settings.curl;
    if (!this.current()) this.loadSliders(this.settings);
    this.rebuild();
  }

  private renderRows(): void {
    const list = $('lashRows');
    // Keep the elements while the rows are the same, so a height slider survives its own drag.
    const ids = this.rows.map((r) => r.id).join();
    if (list.dataset.ids !== ids) {
      list.dataset.ids = ids;
      list.replaceChildren(...this.rows.map((r) => this.rowItem(r.id)));
    }
    this.rows.forEach((r, i) => {
      const li = list.children[i] as HTMLElement;
      li.classList.toggle('on', r.id === this.row);
      const range = li.querySelector('input')!;
      range.value = String(r.height);
      range.style.setProperty('--p', `${((r.height + 1) / (MAX_HEIGHT + 1)) * 100}%`);
      const n = this.lashes.filter((l) => l.row === r.id).length;
      const name = `${r.lid === 'lower' ? 'Lower' : 'Upper'} ${this.rows.slice(0, i + 1).filter((x) => x.lid === r.lid).length}`;
      li.querySelector('.sub-name')!.textContent = name;
      range.setAttribute('aria-label', `${name} distance from the lash line`);
      li.title = `${n} cluster${n === 1 ? '' : 's'}. New lashes go in the selected row.`;
      li.querySelector('output')!.textContent = `${r.height > 0 ? '+' : ''}${r.height.toFixed(1)} mm`;
      li.querySelector('button')!.disabled = this.rows.filter((x) => x.lid === r.lid).length === 1; // each lid keeps one
    });
    $<HTMLButtonElement>('lashAddRow').disabled = this.rows.length >= MAX_ROWS;
  }

  private rowItem(id: number): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'sub-row lash-row';
    li.onclick = () => this.pickRow(id);
    const name = Object.assign(document.createElement('span'), { className: 'sub-name' });
    const range = Object.assign(document.createElement('input'), { type: 'range', className: 'cute-range', min: '-1', max: String(MAX_HEIGHT), step: '0.1', title: 'How far this row is from the lash line, away from the eye' });
    range.oninput = () => {
      this.checkpoint(`row${id}`);
      this.rows.find((r) => r.id === id)!.height = +range.value;
      this.pickRow(id);
    };
    const del = Object.assign(document.createElement('button'), { className: 'mini-btn danger', title: 'Delete this row and its lashes', innerHTML: ICONS.trash });
    del.onclick = (e) => {
      e.stopPropagation();
      this.checkpoint();
      const { lid } = this.rowOf(id);
      this.lashes = this.lashes.filter((l) => l.row !== id);
      this.rows = this.rows.filter((r) => r.id !== id);
      if (this.row === id) this.row = this.rows.findLast((r) => r.lid === lid)!.id;
      if (!this.current()) this.selected = null;
      this.rebuild();
    };
    li.append(name, range, document.createElement('output'), del);
    return li;
  }

  private bindUI(): void {
    for (const s of SLIDERS) {
      const el = $<HTMLInputElement>(s.id);
      el.addEventListener('input', () => this.apply({ [s.key]: +el.value }));
    }
    document.querySelectorAll<HTMLButtonElement>('#lashPreset button').forEach((b) => (b.onclick = () => this.apply({ preset: b.dataset.preset as LashPreset })));
    document.querySelectorAll<HTMLButtonElement>('#lashMode button').forEach((b) => (b.onclick = () => this.setMode(b.dataset.mode as Mode)));
    $('lashAddRow').onclick = () => {
      this.checkpoint();
      const id = this.nextId++;
      // Another row on the same lid as the selected one, listed after the others there.
      const { lid } = this.rowOf(this.row);
      const same = this.rows.filter((r) => r.lid === lid);
      this.rows.splice(this.rows.indexOf(same[same.length - 1]) + 1, 0, { id, height: Math.min(MAX_HEIGHT, Math.max(...same.map((r) => r.height)) + 1), ...(lid ? { lid } : {}) });
      this.pickRow(id);
    };
    $('lashColourAll').onclick = () => {
      if (!this.lashes.length) return;
      this.checkpoint();
      const color = this.colour();
      for (const l of this.lashes) l.color = color;
      this.rebuild();
    };
    $('lashClear').onclick = () => {
      if (!this.lashes.length || !confirm(`Remove all ${this.lashes.length} lash clusters?`)) return;
      this.checkpoint();
      this.lashes = [];
      this.selected = null;
      this.rebuild();
    };
    this.loadSliders(this.settings);
  }
}
