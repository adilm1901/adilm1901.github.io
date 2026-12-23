/**
 * The "Try on installed CC" card: list makeup from your Mods folder (or a
 * .package you pick) and wear it in the 3D view. Nothing is copied into your
 * layers or exports; the files are only read.
 */
import { blendMode, type CompositionMethod } from './blendModes';
import type { LayerId } from './config';
import type { Layer, LayerStack } from './layers';
import { ccTexture, listCcItems, type CcItem, type CcSwatch } from './ripper/ccParts';
import { fileSource } from './ripper/dbpf';
import { GameFiles } from './ripper/gameFiles';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const MAX_ROWS = 150;

/** `openMods` asks for the folder if needed; null = the user backed out. */
export function setupCcPanel(stack: LayerStack, openMods: (say: (m: string) => void) => Promise<GameFiles | null>): void {
  let files: GameFiles | null = null;
  let items: CcItem[] = [];
  let slot = 'all';
  let busy = false;
  let job = 0;
  /** What each layer is wearing, by layer. */
  const worn = new Map<LayerId, { item: CcItem; swatch: CcSwatch }>();

  const say = (msg: string, bad = false) => {
    $('ccStatus').textContent = msg;
    $('ccStatus').classList.toggle('bad', bad);
  };

  async function use(get: () => Promise<GameFiles | null>): Promise<void> {
    if (busy) return;
    busy = true;
    try {
      const g = await get();
      if (!g) return say('');
      const found = await listCcItems(g, (d, t) => say(`Reading CC… ${d} / ${t}`));
      files = g;
      items = found;
      slot = 'all';
      say(found.length ? `${found.length} makeup and skin items. Click a swatch to try it on.` : 'No makeup or skin details found there.', !found.length);
      render();
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') say('');
      else say(`Couldn't read that: ${(e as Error).message}`, true);
    } finally {
      busy = false;
    }
  }

  $('ccMods').onclick = () => use(() => openMods(say));
  $<HTMLInputElement>('ccFile').onchange = (e) => {
    const input = e.target as HTMLInputElement;
    const picked = [...(input.files ?? [])];
    input.value = ''; // so picking the same file again after a re-export works
    if (picked.length) void use(() => GameFiles.load(picked.map((f) => ({ source: fileSource(f, f.name), origin: 'cc' as const, path: f.name }))));
  };
  $('ccSearch').oninput = render;
  $('ccOff').onclick = () => {
    for (const id of [...worn.keys()]) stack.setPreview(stack.get(id), null);
    worn.clear();
    job++;
    render();
  };
  // Painting on a category takes its CC off, so you always see your own strokes.
  stack.onPreviewDropped = (l: Layer) => {
    worn.delete(l.id);
    render();
  };

  async function wear(item: CcItem, swatch: CcSwatch): Promise<void> {
    const layer = stack.get(item.layer);
    const mine = ++job;
    if (worn.get(item.layer)?.swatch === swatch) {
      stack.setPreview(layer, null);
      worn.delete(item.layer);
      return render();
    }
    const img = files && (await ccTexture(files, swatch).catch(() => null));
    if (mine !== job) return; // another swatch was clicked meanwhile
    if (!img) return say("That item's texture isn't in the files that were read. If it recolours a game item, load your Sim first so the game files are read too.", true);
    const method = (swatch.method >= 0 && swatch.method <= 4 ? swatch.method : 0) as CompositionMethod;
    stack.setPreview(layer, img, method);
    worn.set(item.layer, { item, swatch });
    say(`${item.name}: ${item.slotLabel}, blend “${blendMode(method).name}”. Your own ${layer.name.toLowerCase()} is hidden while it's on.`);
    render();
  }

  function render(): void {
    $('ccBrowse').hidden = !items.length;
    $('ccOff').hidden = !worn.size;
    const labels = [...new Set(items.map((i) => i.slotLabel))];
    $('ccTabs').replaceChildren(
      ...['all', ...labels].map((l) => {
        const b = document.createElement('button');
        b.textContent = l === 'all' ? 'All' : l;
        b.classList.toggle('on', l === slot);
        b.onclick = () => {
          slot = l;
          render();
        };
        return b;
      }),
    );
    const q = $<HTMLInputElement>('ccSearch').value.trim().toLowerCase();
    const match = items.filter((i) => (slot === 'all' || i.slotLabel === slot) && (!q || `${i.name} ${i.source}`.toLowerCase().includes(q)));
    const list = $('ccList');
    const top = list.scrollTop;
    list.replaceChildren(
      ...match.slice(0, MAX_ROWS).map((item) => {
        const li = document.createElement('li');
        const name = document.createElement('b');
        name.textContent = item.name;
        const from = document.createElement('small');
        from.textContent = `${item.slotLabel} · ${item.source.split('/').pop()}`;
        from.title = item.source;
        const row = document.createElement('div');
        row.className = 'cc-swatches';
        item.swatches.forEach((s, i) => {
          const b = document.createElement('button');
          b.style.background = s.colour ?? '#ccc';
          b.title = `Swatch ${i + 1}`;
          b.classList.toggle('on', worn.get(item.layer)?.swatch === s);
          b.onclick = () => void wear(item, s);
          row.append(b);
        });
        li.append(name, from, row);
        return li;
      }),
    );
    list.scrollTop = top;
    $('ccMore').textContent = match.length > MAX_ROWS ? `Showing ${MAX_ROWS} of ${match.length}. Search to narrow it down.` : match.length ? '' : 'Nothing matches.';
  }
}
