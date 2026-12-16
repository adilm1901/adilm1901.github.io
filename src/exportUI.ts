/**
 * The Export dialog: painted layers → one Sims 4 .package of CAS items.
 *
 * Thumbnails are real renders: the head drawn off-screen with only that
 * layer showing, from the camera preset that suits it (lips, eyes or face).
 */
import { blendMode } from './blendModes';
import { exportAll, hasPaint } from './export';
import type { Layer, LayerStack } from './layers';
import { buildPackage, slotsFor, swatchColour, type ExportItem, type Slot } from './pack/makeup';
import { encodeThumbnail, THUMB_H, THUMB_W } from './pack/thumbnail';
import type { HeadScene } from './scene';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const CREATOR_KEY = 'makeup.creator';

const VIEW_FOR: Record<string, keyof typeof HeadScene.VIEWS> = { lipstick: 'lips', eyeshadow: 'eyes', eyeliner: 'eyes' };

interface Row {
  layer: Layer;
  on: boolean;
  name: string;
  slot: Slot;
  thumb: ImageData;
}

export function setupExport(stack: LayerStack, view: HeadScene, sync: () => void): void {
  const dialog = $<HTMLDialogElement>('exportDialog');
  const list = $('expList');
  const creator = $<HTMLInputElement>('expCreator');
  const go = $<HTMLButtonElement>('expGo');
  const say = (msg: string, bad = false) => {
    $('expProgress').textContent = msg;
    $('expProgress').classList.toggle('bad', bad);
  };
  creator.value = localStorage.getItem(CREATOR_KEY) ?? '';
  creator.oninput = () => localStorage.setItem(CREATOR_KEY, creator.value.trim());
  let rows: Row[] = [];

  /** The head with only `layer` showing, at 2× thumbnail size, scaled down for smooth edges. */
  function renderThumb(layer: Layer): ImageData {
    const shown = stack.layers.map((l) => l.visible);
    stack.layers.forEach((l) => (l.visible = l === layer));
    sync();
    const big = view.snapshot(THUMB_W * 2, THUMB_H * 2, VIEW_FOR[layer.id] ?? 'face');
    stack.layers.forEach((l, i) => (l.visible = shown[i]));
    sync();
    const src = document.createElement('canvas');
    src.width = big.width;
    src.height = big.height;
    src.getContext('2d')!.putImageData(big, 0, 0);
    const dst = document.createElement('canvas');
    dst.width = THUMB_W;
    dst.height = THUMB_H;
    const ctx = dst.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(src, 0, 0, THUMB_W, THUMB_H);
    return ctx.getImageData(0, 0, THUMB_W, THUMB_H);
  }

  function render(): void {
    $('expEmpty').hidden = rows.length > 0;
    go.disabled = !rows.some((r) => r.on);
    list.replaceChildren(
      ...rows.map((r) => {
        const li = document.createElement('li');
        li.className = 'exp-item';
        li.classList.toggle('off', !r.on);

        const tick = Object.assign(document.createElement('input'), { type: 'checkbox', checked: r.on, title: 'Include this item' });
        tick.onchange = () => {
          r.on = tick.checked;
          render();
        };

        const c = document.createElement('canvas');
        c.width = THUMB_W;
        c.height = THUMB_H;
        c.getContext('2d')!.putImageData(r.thumb, 0, 0);
        const img = Object.assign(document.createElement('img'), { src: c.toDataURL(), alt: `${r.layer.name} thumbnail` });

        const fields = document.createElement('div');
        fields.className = 'fields';
        const name = Object.assign(document.createElement('input'), { type: 'text', value: r.name, maxLength: 40, placeholder: 'Item name' });
        name.oninput = () => (r.name = name.value);
        const slots = slotsFor(r.layer.id);
        const row1 = document.createElement('div');
        row1.className = 'row';
        row1.append(name);
        if (slots.length > 1) {
          // Details have several slots; one item per slot can be worn, so pick a free one.
          const sel = document.createElement('select');
          sel.title = 'Which Create-a-Sim slot it goes in';
          for (const s of slots) sel.append(new Option(s.label, s.id, false, s.id === r.slot.id));
          sel.onchange = () => (r.slot = slots.find((s) => s.id === sel.value)!);
          row1.append(sel);
        }
        const colour = swatchColour(layerImage(r.layer));
        const hex = '#' + (colour & 0xffffff).toString(16).padStart(6, '0');
        const info = document.createElement('div');
        info.className = 'row';
        info.innerHTML = '<span class="sw"></span><small></small>';
        (info.firstElementChild as HTMLElement).style.background = hex;
        info.lastElementChild!.textContent = `${r.layer.name} layer · blend: ${blendMode(r.layer.method).name}${slots.length === 1 ? ` · CAS: ${r.slot.label}` : ''}`;
        fields.append(row1, info);
        li.append(tick, img, fields);
        return li;
      }),
    );
  }

  function layerImage(layer: Layer) {
    const d = layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    return { width: d.width, height: d.height, rgba: d.data };
  }

  $('exportAll').onclick = () => {
    say('');
    rows = stack.layers
      .filter(hasPaint)
      .reverse() // top of the stack first, like the layer list
      .map((layer) => ({ layer, on: true, name: layer.name, slot: slotsFor(layer.id)[0], thumb: renderThumb(layer) }));
    render();
    dialog.showModal();
  };

  go.onclick = async () => {
    const chosen = rows.filter((r) => r.on);
    if (!chosen.length) return;
    const who = creator.value.trim() || 'MakeupPainter';
    go.disabled = true;
    try {
      say('Packing your items…');
      const items: ExportItem[] = [];
      for (const r of chosen) {
        const image = layerImage(r.layer);
        items.push({
          name: r.name.trim() || r.layer.name,
          slot: r.slot,
          method: r.layer.method,
          image,
          colour: swatchColour(image),
          thumbnail: await encodeThumbnail(r.thumb),
        });
      }
      const pkg = await buildPackage(items, who);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      download(new Blob([pkg as BlobPart], { type: 'application/octet-stream' }), `${who.replace(/[^\w-]+/g, '_')}_Makeup_${stamp}.package`);
      say(`Done: ${items.length} item${items.length > 1 ? 's' : ''} in one package (${Math.round(pkg.length / 1024)} KB). Put it in your Mods folder.`);
    } catch (e) {
      say(`Couldn't build the package: ${(e as Error).message}`, true);
    } finally {
      go.disabled = false;
    }
  };

  $('expPngs').onclick = async () => {
    const n = await exportAll(stack);
    say(n ? `Downloaded ${n} PNG${n > 1 ? 's' : ''} and a manifest.` : 'Nothing painted yet.');
  };
}

function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
