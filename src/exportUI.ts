/**
 * The Export dialog: painted layers → one Sims 4 .package of CAS items.
 *
 * Thumbnails are real renders: the head drawn off-screen with only that
 * layer showing, from the camera preset that suits it (lips, eyes or face).
 */
import { blendMode } from './blendModes';
import { exportAll, hasPaint } from './export';
import type { Layer, LayerStack } from './layers';
import { STANDARD_W } from './config';
import { halve } from './pack/lrle';
import { finishesFor, slotsFor, swatchColour, type ExportItem, type Finish, type Slot } from './pack/makeup';
import { encodeThumbnail, THUMB_H, THUMB_W } from './pack/thumbnail';
import { HeadScene } from './scene';
import { Vector3 } from 'three';
import { writePackage, type Resource } from './pack/dbpf';
import { itemResources } from './pack/makeup';
import { lashResources } from './lashes/lashExport';
import type { Lash, LashRow as LashTier } from './lashes/lashGeometry';
import type { LashLine } from './ripper/lashLine';

/** What the export needs from lash mode. */
export interface LashSource {
  line: LashLine | null;
  lashes: Lash[];
  rows: LashTier[];
}

interface LashRow {
  on: boolean;
  name: string;
  thumb: ImageData;
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const CREATOR_KEY = 'makeup.creator';
const SIZE_KEY = 'makeup.textureSize';

const VIEW_FOR: Record<string, keyof typeof HeadScene.VIEWS> = { lipstick: 'lips', eyeshadow: 'eyes', eyeliner: 'eyes', brows: 'eyes' };

interface Row {
  layer: Layer;
  on: boolean;
  name: string;
  slot: Slot;
  /** Shine finish, for slots that have them (lipstick, eyeshadow). */
  finish?: Finish;
  thumb: ImageData;
}

export function setupExport(stack: LayerStack, view: HeadScene, sync: () => void, lashSource: () => LashSource): void {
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
  const size = $<HTMLSelectElement>('expSize');
  size.value = localStorage.getItem(SIZE_KEY) === 'hq' ? 'hq' : 'standard';
  size.onchange = () => {
    localStorage.setItem(SIZE_KEY, size.value);
    $('expHqNote').hidden = size.value !== 'hq';
  };
  let rows: Row[] = [];
  let lashRow: LashRow | null = null;
  /** Which Sims the practice head's lashes are for (an uploaded Sim decides this itself). */
  let frame: 'female' | 'male' = 'female';

  /** The head with only `layer` showing (null = no makeup, for lashes), at 2× thumbnail size, scaled down for smooth edges. */
  function renderThumb(layer: Layer | null): ImageData {
    const shown = stack.layers.map((l) => l.visible);
    stack.previewsOff = true;
    stack.layers.forEach((l) => (l.visible = l === layer));
    sync();
    const big = view.snapshot(THUMB_W * 2, THUMB_H * 2, layer ? (VIEW_FOR[layer.id] ?? 'face') : lashCamera());
    stack.layers.forEach((l, i) => (l.visible = shown[i]));
    stack.previewsOff = false;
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

  /** Three-quarter close-up of the Sim's left eye: lashes read best in profile. */
  function lashCamera(): { pos: readonly number[]; target: readonly number[] } {
    const line = lashSource().line;
    const root = view.model;
    if (!line || !root) return HeadScene.VIEWS.eyes;
    root.updateMatrixWorld(true);
    const mid = line.left[Math.floor(line.left.length / 2)].p;
    const t = root.localToWorld(new Vector3(mid[0], mid[1], mid[2])).add(new Vector3(-0.02, 0.03, 0));
    return { pos: [t.x + 0.6, t.y + 0.08, t.z + 0.8], target: [t.x, t.y, t.z] };
  }

  function thumbImg(thumb: ImageData, alt: string): HTMLImageElement {
    const c = document.createElement('canvas');
    c.width = THUMB_W;
    c.height = THUMB_H;
    c.getContext('2d')!.putImageData(thumb, 0, 0);
    return Object.assign(document.createElement('img'), { src: c.toDataURL(), alt });
  }

  function lashItem(r: LashRow): HTMLLIElement {
    const li = document.createElement('li');
    li.className = 'exp-item';
    li.classList.toggle('off', !r.on);
    const tick = Object.assign(document.createElement('input'), { type: 'checkbox', checked: r.on, title: 'Include the lashes' });
    tick.onchange = () => {
      r.on = tick.checked;
      render();
    };
    const fields = document.createElement('div');
    fields.className = 'fields';
    const row1 = document.createElement('div');
    row1.className = 'row';
    const name = Object.assign(document.createElement('input'), { type: 'text', value: r.name, maxLength: 40, placeholder: 'Item name' });
    name.oninput = () => (r.name = name.value);
    row1.append(name);
    const { lashes, line } = lashSource();
    const colours = [...new Set(lashes.map((l) => l.color))];
    const info = document.createElement('div');
    info.className = 'row';
    info.innerHTML = '<span class="sw"></span><small></small>';
    (info.firstElementChild as HTMLElement).style.background = colours[0];
    info.lastElementChild!.textContent = `${lashes.length} lash clusters · ${colours.length} colour${colours.length > 1 ? 's' : ''} · CAS: Accessories › Glasses (${line?.gender === 'male' ? 'masculine' : 'feminine'} frame, teen to elder)${line?.anchors ? '' : '. For the best fit in game, upload this Sim again: it was loaded before lashes learned to follow the face shape.'}`;
    if (view.isPlaceholder) {
      info.lastElementChild!.textContent = `${lashes.length} lash clusters · CAS: Accessories › Glasses, teen to elder`;
      const pick = document.createElement('select');
      pick.title = 'Which Sims these lashes are for';
      pick.append(new Option('For feminine frame', 'female', false, frame === 'female'), new Option('For masculine frame', 'male', false, frame === 'male'));
      pick.onchange = () => (frame = pick.value as typeof frame);
      row1.append(pick);
    }
    fields.append(row1, info);
    li.append(tick, thumbImg(r.thumb, 'Lashes thumbnail'), fields);
    return li;
  }

  function render(): void {
    $('expEmpty').hidden = rows.length > 0 || !!lashRow;
    go.disabled = !rows.some((r) => r.on) && !lashRow?.on;
    list.replaceChildren(
      ...(lashRow ? [lashItem(lashRow)] : []),
      ...rows.map((r) => {
        const li = document.createElement('li');
        li.className = 'exp-item';
        li.classList.toggle('off', !r.on);

        const tick = Object.assign(document.createElement('input'), { type: 'checkbox', checked: r.on, title: 'Include this item' });
        tick.onchange = () => {
          r.on = tick.checked;
          render();
        };

        const img = thumbImg(r.thumb, `${r.layer.name} thumbnail`);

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
          sel.onchange = () => {
            r.slot = slots.find((s) => s.id === sel.value)!;
            r.finish = finishesFor(r.slot)[0];
            render();
          };
          row1.append(sel);
        }
        const finishes = finishesFor(r.slot);
        if (finishes.length) {
          // Shine is a separate map linked from the CAS part, so it's an export choice.
          const sel = document.createElement('select');
          sel.title = 'Shine only: a separate map from the blend. The web preview shows colour, not shine.';
          for (const f of finishes) sel.append(new Option(`Shine: ${f.label}`, f.id, false, f.id === r.finish?.id));
          sel.onchange = () => (r.finish = finishes.find((f) => f.id === sel.value));
          row1.append(sel);
        }
        const colour = swatchColour(layerImage(r.layer));
        const hex = '#' + (colour & 0xffffff).toString(16).padStart(6, '0');
        const info = document.createElement('div');
        info.className = 'row';
        info.innerHTML = '<span class="sw"></span><small></small>';
        (info.firstElementChild as HTMLElement).style.background = hex;
        const sheer = r.layer.opacity < 1 ? ` · opacity ${Math.round(r.layer.opacity * 100)}%` : '';
        info.lastElementChild!.textContent = `${r.layer.name} layer · blend: ${blendMode(r.layer.method).name}${sheer}${slots.length === 1 ? ` · CAS: ${r.slot.label}` : ''}`;
        fields.append(row1, info);
        li.append(tick, img, fields);
        return li;
      }),
    );
  }

  /** The layer's pixels with its Opacity slider baked into alpha, as the preview shows it. */
  function layerImage(layer: Layer) {
    const d = layer.ctx.getImageData(0, 0, layer.canvas.width, layer.canvas.height);
    if (layer.opacity < 1) for (let i = 3; i < d.data.length; i += 4) d.data[i] = Math.round(d.data[i] * layer.opacity);
    return { width: d.width, height: d.height, rgba: d.data };
  }

  /** `layerImage` at the chosen texture size. */
  function sizedImage(layer: Layer) {
    const img = layerImage(layer);
    const hq = size.value === 'hq';
    if (!hq) return img.width > STANDARD_W ? halve(img) : img;
    if (img.width > STANDARD_W) return img;
    const from = document.createElement('canvas');
    Object.assign(from, { width: img.width, height: img.height });
    from.getContext('2d')!.putImageData(new ImageData(img.rgba, img.width, img.height), 0, 0);
    const to = Object.assign(document.createElement('canvas'), { width: img.width * 2, height: img.height * 2 });
    const ctx = to.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(from, 0, 0, to.width, to.height);
    const d = ctx.getImageData(0, 0, to.width, to.height);
    return { width: d.width, height: d.height, rgba: d.data };
  }

  $('exportAll').onclick = () => {
    say('');
    $('expHqNote').hidden = size.value !== 'hq';

    stack.flush();
    rows = stack.layers
      .filter(hasPaint)
      .reverse() // top of the stack first, like the layer list
      .map((layer) => {
        const slot = slotsFor(layer.id)[0];
        return { layer, on: true, name: layer.name, slot, finish: finishesFor(slot)[0], thumb: renderThumb(layer) };
      });
    const lash = lashSource();
    $('expPractice').hidden = !view.isPlaceholder || !rows.length; // lashes do fit
    lashRow = lash.line && lash.lashes.length ? { on: true, name: lashRow?.name ?? 'Lashes', thumb: renderThumb(null) } : null;
    render();
    dialog.showModal();
  };

  go.onclick = async () => {
    const chosen = rows.filter((r) => r.on);
    const withLashes = !!lashRow?.on;
    if (!chosen.length && !withLashes) return;
    const who = creator.value.trim() || 'Bareface';
    go.disabled = true;
    try {
      say('Packing your items…');
      const items: ExportItem[] = [];
      for (const r of chosen) {
        const image = sizedImage(r.layer);
        items.push({
          name: r.name.trim() || r.layer.name,
          slot: r.slot,
          method: r.layer.method,
          finish: r.finish,
          image,
          colour: swatchColour(image),
          thumbnail: await encodeThumbnail(r.thumb),
        });
      }
      const resources: Resource[] = items.flatMap((i) => itemResources(i, who));
      if (withLashes && lashRow) {
        const { lashes, rows: tiers } = lashSource();
        const line = view.exportLashLine(frame);
        resources.push(...lashResources({ name: lashRow.name.trim() || 'Lashes', creator: who, line: line!, lashes, rows: tiers, thumbnail: await encodeThumbnail(lashRow.thumb) }));
      }
      const pkg = await writePackage(resources);
      const count = items.length + (withLashes ? 1 : 0);
      const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
      const kind = items.length ? 'Makeup' : 'Lashes';
      download(new Blob([pkg as BlobPart], { type: 'application/octet-stream' }), `${who.replace(/[^\w-]+/g, '_')}_${kind}_${stamp}.package`);
      say(`Done: ${count} item${count > 1 ? 's' : ''} in one package (${Math.round(pkg.length / 1024)} KB). Put it in your Mods folder.`);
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
