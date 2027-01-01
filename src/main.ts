import './style.css';
import { setupCcPanel } from './ccPanel';
import { setupLighting } from './lighting';
import { beautyMark, blendDab, DirtyRect, scatter, stamp } from './brush';
import { BLEND_MODES, type CompositionMethod } from './blendModes';
import { TEX_H, TEX_SCALE, TEX_W, type Tool } from './config';
import { drawStrand } from './hair';
import { Mover } from './mover';
import { clearStartingHead, fromStored, loadLocalBaseHead, loadStartingHead, saveStartingHead, toStored } from './modelStore';
import { History } from './history';
import { ICONS, type IconName } from './icons';
import { LayerStack, MAX_SUBS, newSub,  type Layer, type SubLayer } from './layers';
import { Painter } from './painter';
import { addCustom, CUSTOM_MAX, loadCustom, loadRecent, PALETTES, pushRecent, removeCustom } from './palettes';
import { LashMode } from './lashes/lashMode';
import { LASH_DEFAULTS } from './lashes/lashGeometry';
import { ColourMixer } from './colourPicker';
import { HeadScene } from './scene';
import { createSkinMaterial } from './skinMaterial';
import { renderReport, setupRipper } from './ripperUI';
import { setupExport } from './exportUI';
import { buildSkin, type RipReport } from './ripper/rip';
import { shiftValue } from './ripper/skin';
import { SkintonePanel, type SkintonePick } from './skintonePanel';
import type { SkinKit } from './ripperUI';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const $$ = <T extends HTMLElement>(sel: string) => [...document.querySelectorAll<T>(sel)];

/** Fill every `<span data-icon="name">` with its SVG. */
function hydrateIcons(root: ParentNode = document): void {
  root.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => (el.innerHTML = ICONS[el.dataset.icon as IconName] ?? ''));
}
const icon = (name: IconName, cls = '') => `<span class="${cls}" data-icon="${name}">${ICONS[name]}</span>`;

const stack = new LayerStack();
const history = new History();
const skin = createSkinMaterial(stack, () => mover.boxes);
const view = new HeadScene($('viewport'), skin.material, stack);
const painter = new Painter(view, stack, history);
const canvas = view.renderer.domElement;
const mover = new Mover(canvas, painter, stack, history);
const touch = matchMedia('(pointer: coarse)').matches;

// Paint at twice the game's size unless this looks like a phone, where memory is tight.
const DETAIL_KEY = 'makeup.detail';
stack.resize((localStorage.getItem(DETAIL_KEY) ?? (touch ? '1' : '2')) === '2' ? 2 : 1);
hydrateIcons();

// Exposed for debugging in the console (e.g. inspecting a layer canvas).
Object.assign(window, { app: { stack, history, view, painter, mover } });

/** Rail order and the short, friendly labels shown under each icon. */
const RAIL: { id: string; label: string }[] = [
  { id: 'lipstick', label: 'Lips' },
  { id: 'brows', label: 'Brows' },
  { id: 'eyeshadow', label: 'Shadow' },
  { id: 'eyeliner', label: 'Liner' },
  { id: 'blush', label: 'Blush' },
  { id: 'facepaint', label: 'Paint' },
  { id: 'freckles', label: 'Freckles' },
  { id: 'moles', label: 'Marks' },
  { id: 'skindetail', label: 'Details' },
];

/** Each layer remembers its own colour, so switching layers doesn't paint lipstick-red freckles. */
const layerColor: Record<string, string> = {
  freckles: '#8a5236',
  moles: '#4a2a1c',
  skindetail: '#a0705a',
  facepaint: '#3a86ff',
  blush: '#e07a8a',
  eyeshadow: '#8a5a8c',
  eyeliner: '#1a1414',
  brows: '#3b2a22',
  lipstick: '#b0303c',
};

// ---- Sliders: value bubbles + gradient fill ----------------------------------
const fmt: Record<string, (v: number) => string> = {
  size: (v) => `${v}`,
  browGuide: (v) => (v ? `${Math.round(v * 100)}%` : 'Off'),
  moveSize: (v) => `${Math.round(v * 100)}%`,
  moveWidth: (v) => `${Math.round(v * 100)}%`,
  moveTurn: (v) => `${v}°`,
  flow: (v) => `${Math.round(v * 100)}%`,
  softness: (v) => `${Math.round(v * 100)}%`,
  density: (v) => `${Math.round(v)}`,
  dotSize: (v) => v.toFixed(1),
  variation: (v) => `${Math.round(v * 100)}%`,
  layerOpacity: (v) => `${Math.round(v * 100)}%`,
  diffuse: (v) => `${Math.round(v * 100)}%`,
  smoothing: (v) => (v === 0 ? 'Off' : `${Math.round(v * 100)}%`),
};
/** WebKit can't style the "filled" part of a range natively, so we feed the fill % in as a CSS variable. */
function paintSlider(el: HTMLInputElement): void {
  const p = ((+el.value - +el.min) / (+el.max - +el.min)) * 100;
  el.style.setProperty('--p', `${p}%`);
  const out = document.getElementById(`${el.id}Out`);
  if (out) out.textContent = fmt[el.id]?.(+el.value) ?? el.value;
}
function setSlider(id: string, value: number): void {
  const el = $<HTMLInputElement>(id);
  el.value = String(value);
  paintSlider(el);
}

// ---- Tools ------------------------------------------------------------------
/**
 * Size and mirror are remembered per tool. WHY: a good freckle spray area and
 * a good beauty-mark size differ by ~10x, and moles are rarely symmetric, so
 * sharing one setting would mean re-adjusting on every tool switch.
 */
const toolPrefs: Record<Tool, { size: number; mirror: boolean }> = {
  brush: { size: 18, mirror: true },
  freckles: { size: 30, mirror: true },
  mark: { size: 6, mirror: false },
  blend: { size: 26, mirror: true },
  strand: { size: 1.2, mirror: true },
};

function setTool(tool: Tool): void {
  if (mover.active) setMoving(false);
  toolPrefs[painter.brush.tool] = { size: painter.brush.size, mirror: painter.mirror };
  painter.brush.tool = tool;
  painter.brush.size = toolPrefs[tool].size;
  setSlider('size', painter.brush.size);
  setMirror(toolPrefs[tool].mirror);
  $$<HTMLButtonElement>('#tools button').forEach((b) => b.classList.toggle('on', b.dataset.tool === tool));
  // Only show the settings the current tool actually uses.
  $$<HTMLElement>('[data-for]').forEach((el) => (el.style.display = el.dataset.for!.split(' ').includes(tool) ? '' : 'none'));
  drawBrushPreview();
}
$$<HTMLButtonElement>('#tools button').forEach((b) => (b.onclick = () => setTool(b.dataset.tool as Tool)));

function setMirror(on: boolean): void {
  painter.mirror = on;
  $('mirror').classList.toggle('on', on);
}
function setErase(on: boolean): void {
  painter.brush.erase = on;
  if (on && mover.active) setMoving(false);
  $('erase').classList.toggle('on', on);
  $('cursor').classList.toggle('erase', on);
  drawBrushPreview();
}
$('mirror').onclick = () => setMirror(!painter.mirror);
$('erase').onclick = () => setErase(!painter.brush.erase);

// ---- Category rail + active layer card ----------------------------------------
function railButton(layer: Layer, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'cat';
  b.dataset.layer = layer.id;
  b.title = layer.name;
  b.innerHTML = `${icon(layer.id as IconName, 'blob')}<span>${label}</span><i class="dot"></i>`;
  b.onclick = () => selectLayer(layer);
  return b;
}
for (const { id, label } of RAIL) {
  const layer = stack.get(id);
  $(layer.group === 'makeup' ? 'rail-makeup' : 'rail-details').append(railButton(layer, label));
}

function refreshRail(): void {
  refreshBrowGuide();
  $('lashCat').classList.toggle('active', lashMode.active);
  $$<HTMLButtonElement>('.cat[data-layer]').forEach((b) => {
    const layer = stack.get(b.dataset.layer!);
    b.classList.toggle('active', layer === painter.activeLayer && !lashMode.active);
    b.classList.toggle('hidden-layer', !layer.visible);
    b.querySelector<HTMLElement>('.dot')!.style.background = layerColor[layer.id];
  });
}

/** Cheap "does this layer have any paint?" check for the rail's paint-pot dots. */
function refreshPaintDot(layer: Layer): void {
  stack.flush();
  refreshBrowGuide();
  const d = layer.ctx.getImageData(0, 0, TEX_W, TEX_H).data;
  let painted = false;
  for (let i = 3; i < d.length; i += 64) if (d[i]) { painted = true; break; }
  document.querySelector(`.cat[data-layer="${layer.id}"]`)?.classList.toggle('has-paint', painted);
  refreshBrowGuide();
}

function refreshLayerCard(): void {
  const layer = painter.activeLayer;
  $('layerIcon').innerHTML = ICONS[layer.id as IconName];
  $('layerName').textContent = layer.name;
  $('layerGroup').textContent = layer.group === 'makeup' ? 'Makeup' : 'Skin detail';
  $('layerVis').innerHTML = ICONS[layer.visible ? 'eye' : 'eyeOff'];
  setSlider('layerOpacity', layer.opacity);
  renderBlendPicker();
  renderSubs();
}

/** Blend dropdown: the in-game CompositionMethod this category exports with, by name. */
function renderBlendPicker(): void {
  const layer = painter.activeLayer;
  const sel = $<HTMLSelectElement>('blendSelect');
  sel.replaceChildren(...BLEND_MODES.map((m) => new Option(m.name, String(m.method), false, m.method === layer.method)));
}
$<HTMLSelectElement>('blendSelect').onchange = (e) => {
  painter.activeLayer.method = +(e.target as HTMLSelectElement).value as CompositionMethod;
};

// ---- Sub-layers: up to 4 sheets per category, flattened before blending -------------
const subState = (l: Layer) => ({ subs: [...l.subs], active: l.active });

/** Apply a sub-layer list change with undo, then redraw. */
function changeSubs(edit: (l: Layer) => void): void {
  mover.finish();
  const layer = painter.activeLayer;
  const before = subState(layer);
  edit(layer);
  history.list(layer, before);
  stack.markDirty(layer);
  refreshPaintDot(layer);
  renderSubs();
}

/** A fresh sheet holding `subs` drawn as they look now (opacity baked in, hidden ones skipped). */
function flattened(subs: SubLayer[]): SubLayer {
  const out = newSub();
  Object.assign(out.canvas, { width: TEX_W, height: TEX_H });
  for (const s of subs) {
    if (!s.visible || s.opacity <= 0) continue;
    out.ctx.globalAlpha = s.opacity;
    out.ctx.drawImage(s.canvas, 0, 0);
  }
  out.ctx.globalAlpha = 1;
  return out;
}

function renderSubs(): void {
  const layer = painter.activeLayer;
  const n = layer.subs.length;
  const rows = layer.subs.map((sub, i) => {
    const li = document.createElement('li');
    li.className = 'sub-row';
    li.classList.toggle('on', i === layer.active);
    li.classList.toggle('off', !sub.visible);
    li.onclick = () => {
      mover.finish();
      layer.active = i;
      renderSubs();
    };
    const eye = document.createElement('button');
    eye.className = 'icon-btn small';
    eye.title = sub.visible ? 'Hide this layer' : 'Show this layer';
    eye.innerHTML = ICONS[sub.visible ? 'eye' : 'eyeOff'];
    eye.onclick = (e) => {
      e.stopPropagation();
      sub.visible = !sub.visible;
      stack.markDirty(layer);
      renderSubs();
    };
    const name = Object.assign(document.createElement('span'), { className: 'sub-name', textContent: `Layer ${i + 1}` });
    const range = Object.assign(document.createElement('input'), { type: 'range', className: 'cute-range', min: '0', max: '1', step: '0.01', value: String(sub.opacity), title: 'Layer opacity' });
    const pct = Object.assign(document.createElement('output'), { textContent: `${Math.round(sub.opacity * 100)}%` });
    range.style.setProperty('--p', `${sub.opacity * 100}%`);
    range.onclick = (e) => e.stopPropagation();
    range.oninput = () => {
      sub.opacity = +range.value;
      range.style.setProperty('--p', `${sub.opacity * 100}%`);
      pct.textContent = `${Math.round(sub.opacity * 100)}%`;
      stack.markDirty(layer);
    };
    li.append(eye, name, range, pct);
    return li;
  });
  $('subList').replaceChildren(...rows.reverse()); // top layer first, like the rail
  $<HTMLButtonElement>('subAdd').disabled = n >= MAX_SUBS;
  $<HTMLButtonElement>('subMergeDown').disabled = layer.active === 0;
  $<HTMLButtonElement>('subMergeAll').disabled = n < 2;
  $<HTMLButtonElement>('subDelete').disabled = n < 2;
}

$('subAdd').onclick = () =>
  changeSubs((l) => {
    if (l.subs.length >= MAX_SUBS) return;
    l.subs.splice(l.active + 1, 0, newSub());
    l.active++;
  });
$('subDelete').onclick = () =>
  changeSubs((l) => {
    if (l.subs.length < 2) return;
    l.subs.splice(l.active, 1);
    l.active = Math.max(0, l.active - 1);
  });
$('subMergeDown').onclick = () =>
  changeSubs((l) => {
    if (l.active === 0) return;
    // A new sheet, so undo can put the two originals back untouched.
    l.subs.splice(l.active - 1, 2, flattened(l.subs.slice(l.active - 1, l.active + 1)));
    l.active--;
  });
$('subMergeAll').onclick = () =>
  changeSubs((l) => {
    // Hidden layers aren't part of what you see, so they're kept, not merged.
    const hidden = l.subs.filter((s) => !s.visible);
    l.subs = [flattened(l.subs), ...hidden];
    l.active = 0;
  });

function selectLayer(layer: Layer): void {
  if (lashMode.active) setLashMode(false);
  mover.finish();
  const brows = layer.id === 'brows';
  if (brows && painter.activeLayer !== layer) view.focusBrows();
  document.body.classList.toggle('brow-mode', brows);
  $$<HTMLElement>('#tools [data-layers]').forEach((b) => (b.hidden = (b.dataset.layers === 'brows') !== brows));
  layerColor[painter.activeLayer.id] = painter.brush.color;
  painter.activeLayer = layer;
  setTool(layer.tool);
  setColor(layerColor[layer.id] ?? painter.brush.color, false);
  refreshRail();
  refreshLayerCard();
}

$('layerVis').onclick = () => {
  painter.activeLayer.visible = !painter.activeLayer.visible;
  refreshLayerCard();
  refreshRail();
};
$<HTMLInputElement>('layerOpacity').addEventListener('input', (e) => {
  painter.activeLayer.opacity = +(e.target as HTMLInputElement).value;
});
// ---- Colour: palette tabs, swatches, custom picker -----------------------------
let paletteId = 'classic';

function renderPalette(): void {
  const tabs = [...PALETTES.map((p) => ({ id: p.id, name: p.name })), { id: 'recent', name: 'Recent' }, { id: 'custom', name: 'Custom' }];
  $('paletteTabs').replaceChildren(
    ...tabs.map((t) => {
      const b = Object.assign(document.createElement('button'), { textContent: t.name });
      b.classList.toggle('on', t.id === paletteId);
      b.setAttribute('role', 'tab');
      b.onclick = () => {
        paletteId = t.id;
        renderPalette();
      };
      return b;
    }),
  );
  const custom = paletteId === 'custom';
  const colors = paletteId === 'recent' ? loadRecent() : custom ? loadCustom() : PALETTES.find((p) => p.id === paletteId)!.colors;
  const grid = $('swatchGrid');
  if (!colors.length) {
    const msg = custom ? `Mix a colour below and press “Save to Custom” (up to ${CUSTOM_MAX}).` : 'Colours you paint with show up here.';
    grid.replaceChildren(Object.assign(document.createElement('span'), { className: 'empty', textContent: msg }));
    return;
  }
  grid.replaceChildren(
    ...colors.map((hex) => {
      const b = document.createElement('button');
      b.className = 'sw';
      b.style.background = hex;
      b.title = hex.toUpperCase();
      b.dataset.hex = hex.toLowerCase();
      b.classList.toggle('on', hex.toLowerCase() === painter.brush.color.toLowerCase());
      b.onclick = () => setColor(hex);
      if (custom) {
        const x = Object.assign(document.createElement('span'), { className: 'sw-x', textContent: '×', title: 'Remove from Custom' });
        x.onclick = (e) => {
          e.stopPropagation();
          removeCustom(hex);
          renderPalette();
        };
        b.append(x);
      }
      return b;
    }),
  );
}

// ---- Small screens: one card at a time, picked with the tabs along the bottom ----------
/** The open tab, or '' when the drawer is closed to give the head more room. */
let sheet = 'colour';
function setSheet(name: string): void {
  sheet = name;
  $('app').dataset.sheet = name;
  $$<HTMLButtonElement>('.sheet-tabs button').forEach((b) => {
    b.classList.toggle('on', b.dataset.tab === name);
    b.setAttribute('aria-expanded', String(b.dataset.tab === name));
  });
  document.querySelector('.panel')!.scrollTop = 0;
}
$$<HTMLButtonElement>('.sheet-tabs button').forEach((b) => (b.onclick = () => setSheet(sheet === b.dataset.tab ? '' : b.dataset.tab!)));
setSheet(sheet);

// ---- Lash tech mode --------------------------------------------------------------
const lashMode = new LashMode(
  view,
  canvas,
  () => painter.brush.color,
  () => painter.mirror,
  () => $('lashCat').classList.toggle('has-paint', lashMode?.lashes.length > 0),
);
if (touch) $('controlsHint').textContent = 'Paint with a finger · Pinch to zoom · Drag beside the head to turn it';
const PAINT_CONTROLS = $('controlsHint').textContent!;
const LASH_CONTROLS = touch ? 'Tap for lashes · Drag to turn · Pinch to zoom' : 'Click for lashes · Drag to move · Right-drag to turn · Scroll to zoom';
let colourBeforeLashes: string | null = null;
function setLashMode(on: boolean): void {
  lashMode.setActive(on);
  setTurning(false);
  setMoving(false);
  syncPaused();
  $('controlsHint').textContent = on ? LASH_CONTROLS : PAINT_CONTROLS;
  document.body.classList.toggle('lash-mode', on);
  updateCursor();
  $('lashCard').hidden = !on;
  $('layerTab').textContent = on ? 'Lashes' : 'Layers';
  document.querySelector<HTMLElement>('[data-tab=brush]')!.hidden = on;
  if (sheet) setSheet(on ? 'layers' : sheet);
  $('layerCard').hidden = on;
  $('brushCard').hidden = on;
  if (on) {
    // Lashes start black-brown; your makeup colour comes back when you leave.
    colourBeforeLashes = painter.brush.color;
    setColor(LASH_DEFAULTS.color, false);
  } else if (colourBeforeLashes) {
    setColor(colourBeforeLashes, false);
    colourBeforeLashes = null;
  }
  refreshRail();
}
$('lashCat').onclick = () => setLashMode(!lashMode.active);

// ---- Colour mixer, Save to Custom, dropper --------------------------------------
const mixer = new ColourMixer($('mixer'), (hex) => setColor(hex));
const mixNote = (msg: string) => ($('mixerNote').textContent = msg);
$('mixToggle').onclick = () => {
  const open = $('mixer').hidden;
  $('mixer').hidden = !open;
  $('mixToggle').setAttribute('aria-expanded', String(open));
  mixNote('');
};
$('saveCustom').onclick = () => {
  const hex = painter.brush.color.toLowerCase();
  if (loadCustom().includes(hex)) mixNote('Already in Custom.');
  else if (!addCustom(hex)) return mixNote(`Custom is full (${CUSTOM_MAX}). Press × on a colour there to make room.`);
  else mixNote('Saved to Custom.');
  paletteId = 'custom';
  renderPalette();
};

/**
 * Dropper: the next click on the head takes the colour you see there
 * (lighting included). Rendering and reading the pixel in the same task means
 * the frame is still in the buffer without slowing every frame down.
 */
let dropping = false;
function setDropping(on: boolean): void {
  dropping = on;
  $('dropper').classList.toggle('on', on);
  canvas.classList.toggle('dropping', on);
}
function colourAt(clientX: number, clientY: number): string | null {
  const r = view.renderer;
  const rect = r.domElement.getBoundingClientRect();
  if (clientX < rect.left || clientX > rect.right || clientY < rect.top || clientY > rect.bottom) return null;
  r.render(view.scene, view.camera);
  const gl = r.getContext();
  const dpr = r.getPixelRatio();
  const px = new Uint8Array(4);
  gl.readPixels(Math.floor((clientX - rect.left) * dpr), Math.floor((rect.bottom - clientY) * dpr), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  if (px[3] < 128) return null; // background, not the head
  return '#' + [px[0], px[1], px[2]].map((c) => c.toString(16).padStart(2, '0')).join('');
}
$('dropper').onclick = () => setDropping(!dropping);
// Capture phase, so the click that picks a colour never reaches the painter.
window.addEventListener(
  'pointerdown',
  (e) => {
    if (!dropping || e.target !== canvas) return;
    e.stopPropagation();
    e.preventDefault();
    const hex = colourAt(e.clientX, e.clientY);
    if (hex) setColor(hex);
    setDropping(false);
  },
  true,
);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && dropping) setDropping(false);
});

function setColor(hex: string, remember = true): void {
  painter.brush.color = hex;
  if (lashMode.active) {
    lashMode.colourChanged(hex);
    remember = false; // lash colours aren't a makeup layer's colour
  }
  mixer.set(hex);
  $('colorChip').style.background = hex;
  $$<HTMLButtonElement>('.sw').forEach((b) => b.classList.toggle('on', b.dataset.hex === hex.toLowerCase()));
  if (remember) layerColor[painter.activeLayer.id] = hex;
  refreshRail();
  drawBrushPreview();
}

// "Recent" fills from colours actually used in a stroke, not every swatch you hover over.
canvas.addEventListener('pointerup', () => {
  if (painter.brush.erase) return;
  pushRecent(painter.brush.color);
  if (paletteId === 'recent') renderPalette();
});

// ---- Brush sliders + live preview ----------------------------------------------
const bindSlider = (id: string, apply: (v: number) => void) => {
  const el = $<HTMLInputElement>(id);
  const run = () => {
    paintSlider(el);
    apply(+el.value);
    drawBrushPreview();
  };
  el.addEventListener('input', run);
  run();
};
bindSlider('size', (v) => (painter.brush.size = v));
bindSlider('flow', (v) => (painter.brush.flow = v));
// "Softness" is friendlier than "hardness" (and it's what Facecard calls it): softness = 1 - hardness.
bindSlider('softness', (v) => (painter.brush.hardness = 1 - v));
bindSlider('density', (v) => (painter.brush.density = v));
bindSlider('dotSize', (v) => (painter.brush.dotSize = v));
bindSlider('variation', (v) => (painter.brush.variation = v));
bindSlider('browGuide', () => refreshBrowGuide());
bindSlider('diffuse', (v) => (painter.brush.diffuse = v));
bindSlider('smoothing', (v) => (painter.smoothing = v));
paintSlider($<HTMLInputElement>('layerOpacity'));

/**
 * A little test squiggle drawn with the *real* brush code, so size, strength,
 * softness and the freckle settings are visible before you touch the face.
 */
function drawBrushPreview(): void {
  const c = $<HTMLCanvasElement>('brushPreview');
  const dpr = window.devicePixelRatio || 1;
  const w = c.clientWidth || 232;
  const h = 64;
  if (c.width !== Math.round(w * dpr)) {
    c.width = Math.round(w * dpr);
    c.height = Math.round(h * dpr);
  }
  const ctx = c.getContext('2d')!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const b = { ...painter.brush, erase: false, color: painter.brush.erase ? '#a3adb9' : painter.brush.color };
  const r = Math.min(b.size, 22);
  const rect = new DirtyRect();
  if (b.tool === 'strand' && !painter.brush.erase) {
    const path = Array.from({ length: 30 }, (_, i) => ({ x: 40 + (i / 29) * (w - 80), y: h * 0.78 - Math.sin((i / 29) * 1.7) * h * 0.5 }));
    return drawStrand(ctx, path, Math.min(b.size * 3, 24), b.color, Math.min(1, b.flow + 0.3));
  }
  if (b.tool === 'mark') {
    beautyMark(ctx, w / 2, h / 2, Math.min(b.size, 18), b, rect);
    return;
  }
  if (b.tool === 'blend') {
    // Hard-edged two-colour stripes, then a blend stroke across the middle, so
    // the preview shows a before (edges) and after (centre) of blending.
    ctx.fillStyle = painter.brush.color;
    ctx.fillRect(8, h / 2 - 14, w - 16, 12);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(8, h / 2 - 2, w - 16, 12);
    for (let x = w * 0.3; x <= w * 0.7; x += Math.max(1, r * 0.25)) {
      blendDab(ctx, x, h / 2, r, { ...b, flow: Math.max(b.flow, 0.25) }, rect);
    }
    return;
  }
  const step = Math.max(1, r * (b.tool === 'freckles' ? 0.8 : 0.2));
  for (let x = r + 8; x <= w - r - 8; x += step) {
    const y = h / 2 + Math.sin((x / w) * Math.PI * 2) * (h / 2 - r - 4) * 0.6;
    if (b.tool === 'freckles') scatter(ctx, x, y, r, { ...b, dotSize: Math.min(b.dotSize, 6) }, rect);
    else stamp(ctx, x, y, r, b);
  }
}

// ---- Ring cursor ----------------------------------------------------------------
/**
 * Facecard-style ring showing exactly what a dab will cover. Updated once per
 * animation frame (pointermove can fire far more often than we can raycast).
 */
let hover: { x: number; y: number } | null = null;
let rightDown = false;
canvas.addEventListener('pointermove', (e) => (hover = { x: e.clientX, y: e.clientY }));
canvas.addEventListener('pointerleave', () => (hover = null));
// A lifted finger isn't hovering anywhere.
for (const type of ['pointerup', 'pointercancel'] as const) window.addEventListener(type, (e) => e.pointerType !== 'mouse' && (hover = null));
canvas.addEventListener('pointerdown', (e) => e.button === 2 && (rightDown = true));
window.addEventListener('pointerup', (e) => {
  if (e.button === 2) rightDown = false;
  if (e.button === 0 && e.target === canvas) refreshPaintDot(painter.activeLayer);
  if (touch && e.target === canvas) document.body.classList.add('hint-seen');
});

function updateCursor(): void {
  const ring = $('cursor');
  const r = hover && !rightDown && !lashMode.active && !turning && !mover.active ? painter.brushScreenRadius(hover.x, hover.y) : null;
  canvas.classList.toggle('over-head', r !== null);
  if (r === null || !hover) return void (ring.style.display = 'none');
  const box = canvas.getBoundingClientRect();
  const d = Math.max(6, r * 2);
  Object.assign(ring.style, {
    display: 'block',
    width: `${d}px`,
    height: `${d}px`,
    transform: `translate(${hover.x - box.left - d / 2}px, ${hover.y - box.top - d / 2}px)`,
  });
}

// ---- Camera shortcuts -------------------------------------------------------------
$$<HTMLButtonElement>('.view-chips button').forEach(
  (b) =>
    (b.onclick = () => {
      // An uploaded Sim's eyes have a known place; the preset is only a guess.
      if (b.dataset.view === 'eyes' && lashMode.available) lashMode.frameEyes();
      else if (b.dataset.view === 'brows') view.focusBrows();
      else view.focus(b.dataset.view as keyof typeof HeadScene.VIEWS);
    }),
);

// Only one thing owns a press on the head: the brush, lashes, Turn or Move.
const syncPaused = () => (painter.paused = turning || mover.active || lashMode.active);

// ---- Move tool: pick up a piece of paint, drag it, resize it, turn it ----------------
let sheetBeforeMove = '';
function setMoving(on: boolean): void {
  if (on === mover.active) return;
  if (on) {
    setTurning(false);
    if (painter.brush.erase) setErase(false);
    sheetBeforeMove = sheet;
    if (touch) setSheet(''); // the drawer would cover half the face
  } else if (touch && !sheet) setSheet(sheetBeforeMove);
  mover.setActive(on);
  syncPaused();
}
mover.onChange = () => {
  const m = mover;
  $('move').classList.toggle('on', m.active);
  $('move').setAttribute('aria-pressed', String(m.active));
  document.body.classList.toggle('moving', m.active);
  $('moveBar').hidden = !m.active;
  $('moveShape').hidden = !m.selected;
  $('moveDelete').hidden = !m.selected;
  $('moveNote').textContent = m.selected
    ? `${m.sides > 1 ? 'Holding both sides' : 'Holding one piece'}. Drag to move${touch ? '' : ', arrow keys for tiny steps'}.`
    : m.note || `Click something on ${painter.activeLayer.name} to pick it up.`;
  setSlider('moveSize', m.shape.size);
  setSlider('moveWidth', m.shape.width);
  setSlider('moveTurn', (m.shape.turn * 180) / Math.PI);
  $$<HTMLButtonElement>('#moveScope button').forEach((b) => b.classList.toggle('on', b.dataset.scope === m.scope));
  if (!m.selected) refreshPaintDot(painter.activeLayer);
};
$('move').onclick = () => setMoving(!mover.active);
$('moveDone').onclick = () => setMoving(false);
$('moveDelete').onclick = () => mover.remove();
$$<HTMLButtonElement>('#moveScope button').forEach(
  (b) =>
    (b.onclick = () => {
      mover.finish();
      mover.scope = b.dataset.scope as 'piece' | 'layer';
      mover.onChange();
    }),
);
for (const [id, apply] of [
  ['moveSize', (v: number) => mover.setShape({ size: v })],
  ['moveWidth', (v: number) => mover.setShape({ width: v })],
  ['moveTurn', (v: number) => mover.setShape({ turn: (v * Math.PI) / 180 })],
] as const) {
  const el = $<HTMLInputElement>(id);
  el.addEventListener('input', () => {
    paintSlider(el);
    apply(+el.value);
  });
}

// ---- Brows: the Sim's own, as a guide -------------------------------------------------
/** The Sim's own brows are a faint guide while you draw yours, and gone once you've made some (a Sim wears one pair). */
function refreshBrowGuide(): void {
  const own = stack.get('brows');
  $('browBox').hidden = painter.activeLayer !== own || !stack.hasBrows; // nothing to trace on the practice head
  const drawn = own.visible && !!document.querySelector('.cat[data-layer="brows"]')?.classList.contains('has-paint');
  stack.browsShown = painter.activeLayer === own && !document.body.classList.contains('lash-mode') ? +$<HTMLInputElement>('browGuide').value : drawn ? 0 : 1;
}

// ---- Painting detail ------------------------------------------------------------------
function showDetail(): void {
  $$<HTMLButtonElement>('#detail button').forEach((b) => b.classList.toggle('on', +b.dataset.detail! === TEX_SCALE));
}
$$<HTMLButtonElement>('#detail button').forEach(
  (b) =>
    (b.onclick = () => {
      const scale = b.dataset.detail === '2' ? 2 : 1;
      if (scale === TEX_SCALE) return;
      mover.finish();
      stack.resize(scale);
      history.clear(); // its pictures are the old size
      localStorage.setItem(DETAIL_KEY, String(scale));
      showDetail();
    }),
);
showDetail();

// Turn: every drag turns the head, for when it fills the screen (mostly for touch).
let turning = false;
function setTurning(on: boolean): void {
  turning = on;
  if (on && mover.active) setMoving(false);
  syncPaused();
  $('turn').classList.toggle('on', on);
  $('turn').setAttribute('aria-pressed', String(on));
}
$('turn').onclick = () => setTurning(!turning);

// Left-drag: on the head it paints; on empty space, or anywhere in lash mode, it moves the view.
// Capture phase, so it's decided before the camera controls see the press.
window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.target !== canvas || e.button !== 0 || !e.isPrimary) return;
    if (turning) view.drag = 'turn';
    else if (mover.active) view.drag = painter.overHead(e.clientX, e.clientY) ? 'paint' : 'move';
    else view.drag = lashMode.active || !painter.overHead(e.clientX, e.clientY) ? 'move' : 'paint';
  },
  true,
);

// ---- Skintone -----------------------------------------------------------------------
/**
 * Two ways a swatch can show:
 *  - An uploaded Sim keeps a "skin kit" (its game files and face shading), so a
 *    swatch rebuilds the real skin from the game's textures, like CAS does.
 *  - Otherwise there are no textures to use, so the swatch tints the plain
 *    skin colour; a loaded skin image is set aside while you preview.
 */
let skinKit: SkinKit | null = null;
let toneJob = 0;
const skintones = new SkintonePanel((pick) => void applyTone(pick));

async function applyTone({ tone, shift }: SkintonePick): Promise<void> {
  const job = ++toneJob;
  if (skinKit) {
    // Coalesce slider drags: only the newest request draws.
    await new Promise(requestAnimationFrame);
    if (job !== toneJob || !skinKit) return;
    const kit = skinKit;
    const built = await buildSkin(kit.files, tone.id, shift, kit.details, kit.age, kit.gender, kit.eyes);
    if (job !== toneJob || kit !== skinKit) return;
    if (built.skin) {
      stack.setBase(new ImageData(built.skin.rgba as Uint8ClampedArray<ArrayBuffer>, built.skin.width, built.skin.height));
      $('toneHint').textContent = 'Rebuilt from your game files: this is the skin the Sim would have in game.';
    } else $('toneHint').textContent = built.notes[0] ?? 'This skintone has no readable texture.';
    return;
  }
  stack.skin = shiftHex(tone.swatch, shift);
  if (stack.hasBase) stack.baseHidden = true;
  $('toneShowImage').hidden = !stack.hasBase;
  $('toneHint').textContent = stack.hasBase
    ? 'Previewing the swatch colour. Your loaded skin image is a flat picture, so it can only be swapped out, not recoloured. Upload your Sim to switch real skintones.'
    : "See how each layer's in-game blend reacts to different skintones.";
}
$('toneShowImage').onclick = () => {
  stack.baseHidden = false;
  $('toneShowImage').hidden = true;
  $('toneHint').textContent = 'Showing your loaded skin image.';
};

/** A swatch colour with the CAS brightness shift applied (HSV value). */
function shiftHex(hex: string, shift: number): string {
  const n = parseInt(hex.slice(1), 16);
  const px = new Uint8ClampedArray([(n >> 16) & 255, (n >> 8) & 255, n & 255, 255]);
  shiftValue(px, shift);
  return '#' + [px[0], px[1], px[2]].map((v) => v.toString(16).padStart(2, '0')).join('');
}

/** Forget the uploaded Sim's skin kit (another mesh was loaded). */
function dropSkinKit(): void {
  skinKit = null;
  toneJob++;
  skintones.useBuiltin();
  $('toneShowImage').hidden = true;
}

// ---- Your Sim: model parts ------------------------------------------------------------
/** What the head card says about where the current model came from. */
let modelSource: 'placeholder' | 'loaded' | 'starting' = 'placeholder';
/** Files of the current model, kept so it can be saved as the starting head. */
let lastFiles: File[] = [];

// Header "Load Sim" menu: the folder flow first, a mesh file as the fallback.
const loadMenu = $<HTMLDetailsElement>('loadMenu');
$('loadSim').onclick = () => {
  loadMenu.open = false;
  $('openRipper').click();
};
$('model').addEventListener('change', () => (loadMenu.open = false));
document.addEventListener('pointerdown', (e) => {
  if (loadMenu.open && !loadMenu.contains(e.target as Node)) loadMenu.open = false;
});

function renderParts(): void {
  const parts = view.parts;
  const multi = parts.length > 1;
  const isPlaceholder = modelSource === 'placeholder';
  const status = $('partsStatus');
  status.classList.toggle('status-ok', modelSource === 'starting');
  status.textContent =
    modelSource === 'placeholder'
      ? 'This is the practice head: great for trying looks. For makeup that lines up in game, load your own Sim (or the base Sims 4 head) before you paint.'
      : modelSource === 'starting'
        ? '✓ This is your starting head. The painter opens with it.'
        : multi
          ? 'Hide anything covering the face. ★ marks the head the camera frames.'
          : 'Loaded. Press “Use as starting head” to always open with it.';
  $('partsActions').hidden = isPlaceholder;
  $('saveStart').hidden = modelSource === 'starting';
  $('forgetStart').hidden = modelSource !== 'starting';
  $('partsList').replaceChildren(
    ...(multi
      ? parts.map((part) => {
          const li = document.createElement('li');
          li.classList.toggle('hidden-part', !part.object.visible);
          const star = document.createElement('button');
          star.className = 'star';
          star.classList.toggle('on', view.focusPart === part);
          star.textContent = view.focusPart === part ? '★' : '☆';
          star.title = 'This is the head: frame the camera on it';
          star.onclick = () => {
            view.setFocus(view.focusPart === part ? null : part);
            if (modelSource === 'starting') modelSource = 'loaded';
            renderParts();
          };
          const name = Object.assign(document.createElement('span'), { className: 'pname', textContent: part.name, title: part.name });
          const eye = document.createElement('button');
          eye.innerHTML = ICONS[part.object.visible ? 'eye' : 'eyeOff'];
          eye.title = 'Show / hide (hidden parts can\'t be painted)';
          eye.onclick = () => {
            part.object.visible = !part.object.visible;
            if (modelSource === 'starting') modelSource = 'loaded';
            renderParts();
          };
          li.append(star, name, eye);
          return li;
        })
      : []),
  );
}
$('flipModel').onclick = () => {
  view.flip();
  if (modelSource === 'starting') modelSource = 'loaded'; // changed since saving
  renderParts();
};
$('saveStart').onclick = async () => {
  await saveStartingHead({
    files: await toStored(lastFiles),
    hidden: view.parts.filter((p) => !p.object.visible).map((p) => p.name),
    focus: view.focusPart?.name ?? null,
    flipped: view.isFlipped,
  });
  modelSource = 'starting';
  renderParts();
};
$('forgetStart').onclick = async () => {
  await clearStartingHead();
  modelSource = 'loaded';
  renderParts();
};
$('simHelp').onclick = () => $<HTMLDialogElement>('simHelpDialog').showModal();

// ---- Undo / redo / clear -------------------------------------------------------------
const touched = (layer: Layer | null) => {
  if (!layer) return;
  stack.markDirty(layer);
  refreshPaintDot(layer);
  if (layer === painter.activeLayer) renderSubs();
};
const undo = () => {
  mover.finish(); // a move in progress is the step you'd expect to undo
  return lashMode.active ? lashMode.undo() : touched(history.undo());
};
const redo = () => {
  mover.finish();
  return lashMode.active ? lashMode.redo() : touched(history.redo());
};
$('undo').onclick = undo;
$('redo').onclick = redo;
$('clear').onclick = () => {
  mover.finish();
  painter.clearActive();
  refreshPaintDot(painter.activeLayer);
};

window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement && !['range', 'checkbox', 'color'].includes(e.target.type)) return;
  if (document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  // Lash mode shares undo, Mirror and the dropper with painting, not the brush keys.
  if (lashMode.active && !['m', 'i', 'z', 'y'].includes(k)) return;
  if ((e.ctrlKey || e.metaKey) && k === 'z') {
    e.preventDefault();
    if (e.shiftKey) redo();
    else undo();
  } else if ((e.ctrlKey || e.metaKey) && k === 'y') {
    e.preventDefault();
    redo();
  } else if (k === 'v') setMoving(!mover.active);
  else if (mover.active && (k === 'enter' || k === 'escape')) mover.finish();
  else if (mover.active && k.startsWith('arrow') && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();
    const n = e.shiftKey ? 8 : 1;
    mover.nudge(k === 'arrowright' ? n : k === 'arrowleft' ? -n : 0, k === 'arrowdown' ? n : k === 'arrowup' ? -n : 0);
  } else if (k === 'e') setErase(!painter.brush.erase);
  else if (k === 'm') setMirror(!painter.mirror);
  else if (k === 'i') setDropping(!dropping);
  else if (k === '[' || k === ']') {
    painter.brush.size = Math.min(50, Math.max(0.5, painter.brush.size + (k === ']' ? 1 : -1) * (painter.brush.size < 5 ? 0.5 : 1)));
    setSlider('size', painter.brush.size);
    drawBrushPreview();
  }
});

// ---- Files -----------------------------------------------------------------------------
$<HTMLInputElement>('model').onchange = async (e) => {
  const input = e.target as HTMLInputElement;
  const files = [...(input.files ?? [])];
  input.value = ''; // allow re-picking the same file
  if (!files.length) return;
  try {
    await view.loadFiles(files);
    if (files.some((f) => /\.(obj|dae|glb|gltf)$/i.test(f.name))) {
      lastFiles = files;
      modelSource = 'loaded';
      dropSkinKit();
    } else {
      dropSkinKit();
      // Only a texture was picked: keep it with the current model's files.
      lastFiles = [...lastFiles.filter((f) => !f.type.startsWith('image/')), ...files];
    }
    renderParts();
  } catch (err) {
    alert(`Could not load your Sim: ${(err as Error).message}`);
  }
};
$<HTMLInputElement>('base').onchange = async (e) => {
  const file = (e.target as HTMLInputElement).files?.[0];
  if (!file) return;
  dropSkinKit();
  stack.setBase(await createImageBitmap(file));
};
// A rip arrives as plain files (OBJ + skin PNG), so it goes through the same path as a manual load.
async function useRip(files: File[], report: RipReport, kit?: SkinKit): Promise<void> {
  await view.loadFiles(files);
  lastFiles = files;
  modelSource = 'loaded';
  renderParts();
  renderReport($('ripReport'), report, files);
  if (!kit) return dropSkinKit();
  skinKit = kit;
  $('toneShowImage').hidden = true;
  // Every skintone in the game and CC, so the panel matches the Sim's own CAS.
  const tones = await kit.tones;
  if (skinKit !== kit) return;
  skintones.setCatalogue(tones);
  skintones.showSim(kit.toneId, kit.shift);
  $('toneHint').textContent = "Your Sim's skintone and brightness. Pick another to rebuild the skin from your game files.";
}
const { openMods } = setupRipper(useRip);
setupCcPanel(stack, openMods);
setupLighting(view);
Object.assign((window as unknown as { app: object }).app, { useRip, lashMode });
$('exportAll').addEventListener('click', () => mover.finish());
setupExport(stack, view, skin.sync, () => ({ line: view.lashLine, lashes: lashMode.lashes, rows: lashMode.rows }));

// ---- Start-up --------------------------------------------------------------------------
renderPalette();
// Start on lipstick. Set it as active *before* selectLayer, otherwise selectLayer
// would save the default brush colour onto whichever layer was active before.
painter.activeLayer = stack.get('lipstick');
selectLayer(painter.activeLayer);
renderParts();
void loadInitialHead();

/**
 * Open with the best head available: the saved starting head, else a base
 * head dropped into public/local/, else the built-in practice head.
 */
async function loadInitialHead(): Promise<void> {
  try {
    const saved = await loadStartingHead();
    if (saved) {
      const files = fromStored(saved.files);
      await view.loadFiles(files);
      view.applySettings(saved);
      lastFiles = files;
      modelSource = 'starting';
    } else {
      const local = await loadLocalBaseHead();
      if (!local.length) return;
      await view.loadFiles(local);
      lastFiles = local;
      modelSource = 'loaded';
    }
  } catch (err) {
    console.warn('Could not load the starting head, using the practice head.', err);
  }
  renderParts();
}
setMirror(true);
new ResizeObserver(drawBrushPreview).observe($('brushPreview'));

view.renderer.setAnimationLoop(() => {
  stack.flush();
  skin.sync();
  lashMode.sync();
  updateCursor();
  view.render();
});
