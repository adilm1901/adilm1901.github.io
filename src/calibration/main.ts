import '../style.css';
import './calibrate.css';
import { SKINTONES, TEX_H, TEX_W } from '../config';
import { hexToRgb01 } from '../skintone';
import { compositeOverSkin, MODELS, type Model } from './models';
import { drawTile, makeCalibrationCanvas, PATCHES } from './pattern';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const SKIN_NAMES = ['Fair', 'Light', 'Medium', 'Tan', 'Deep', 'Deepest'];
const METHODS = [0, 1, 2, 3, 4];
const STORE = 'calibration-results';

// ---- 1. Texture + legend --------------------------------------------------
$('size').textContent = `${TEX_W}×${TEX_H} px (unconfirmed: see CALIBRATION.md step 1)`;
$('download').onclick = () =>
  makeCalibrationCanvas(TEX_W, TEX_H).toBlob((blob) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'calibration.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }, 'image/png');

const tileCtx = $<HTMLCanvasElement>('tile').getContext('2d')!;
drawTile(tileCtx, 0, 0, 256);
$('legend').replaceChildren(
  ...PATCHES.map((row) => {
    const tr = document.createElement('tr');
    tr.append(...row.map((p) => Object.assign(document.createElement('td'), { textContent: p.label })));
    return tr;
  }),
);

// ---- 2. Prediction grid ---------------------------------------------------
/**
 * Render the tile composited over a flat skin colour with one model.
 * WHY flat skin, not the 3D head: lighting would muddy the comparison. In-game
 * CAS lighting also tints things, so judge by relative behaviour (which patches
 * vanish, which darken, whether 50% grey is invisible), not exact colour.
 */
function prediction(skinHex: string, model: Model): HTMLCanvasElement {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  drawTile(ctx, 0, 0, size);
  const img = ctx.getImageData(0, 0, size, size);
  compositeOverSkin(img.data, hexToRgb01(skinHex), model);
  ctx.putImageData(img, 0, 0);
  return c;
}

const grid = $('grid');
grid.style.gridTemplateColumns = `110px repeat(${MODELS.length}, 128px)`;
grid.append(document.createElement('div'));
for (const m of MODELS) {
  const h = document.createElement('div');
  h.className = 'colhead';
  h.innerHTML = `<b>${m.name}</b><small>${m.note}</small>`;
  grid.append(h);
}
SKINTONES.forEach((hex, i) => {
  const label = document.createElement('div');
  label.className = 'rowhead';
  label.innerHTML = `<i style="background:${hex}"></i>${SKIN_NAMES[i] ?? hex}`;
  grid.append(label, ...MODELS.map((m) => prediction(hex, m)));
});

// ---- 3. Screenshots -------------------------------------------------------
$<HTMLInputElement>('shots').onchange = (e) => {
  for (const file of (e.target as HTMLInputElement).files ?? []) {
    const url = URL.createObjectURL(file);
    const fig = document.createElement('figure');
    const img = Object.assign(document.createElement('img'), { src: url, alt: file.name });
    img.onclick = () => {
      $<HTMLImageElement>('viewerImg').src = url;
      $<HTMLDialogElement>('viewer').showModal();
    };
    const cap = Object.assign(document.createElement('input'), { value: file.name.replace(/\.\w+$/, ''), title: 'Label' });
    fig.append(img, cap);
    $('shotList').append(fig);
  }
};
$('viewer').onclick = () => $<HTMLDialogElement>('viewer').close();

// ---- 4. Results -----------------------------------------------------------
type Result = { model: string; notes: string };
const results: Record<number, Result> = JSON.parse(localStorage.getItem(STORE) ?? '{}');

function writeJson(): void {
  localStorage.setItem(STORE, JSON.stringify(results));
  $<HTMLTextAreaElement>('resultJson').value = JSON.stringify(
    { texture: `${TEX_W}x${TEX_H}`, compositionMethods: results },
    null,
    2,
  );
}

$('results').replaceChildren(
  ...METHODS.map((method) => {
    const r = (results[method] ??= { model: '', notes: '' });
    const tr = document.createElement('tr');
    const sel = document.createElement('select');
    sel.append(
      new Option('— not tested —', ''),
      ...MODELS.map((m) => new Option(m.name, m.id)),
      new Option('None match', 'none'),
    );
    sel.value = r.model;
    sel.onchange = () => ((r.model = sel.value), writeJson());
    const notes = Object.assign(document.createElement('input'), {
      value: r.notes,
      placeholder: 'e.g. 50% grey invisible, liner faded on deep',
    });
    notes.oninput = () => ((r.notes = notes.value), writeJson());
    const th = Object.assign(document.createElement('th'), { textContent: `Method ${method}` });
    const td1 = document.createElement('td');
    const td2 = document.createElement('td');
    td1.append(sel);
    td2.append(notes);
    tr.append(th, td1, td2);
    return tr;
  }),
);
writeJson();
$('copy').onclick = () => navigator.clipboard.writeText($<HTMLTextAreaElement>('resultJson').value);
