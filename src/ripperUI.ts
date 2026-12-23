/**
 * The "Upload your Sim" dialog: choose folders → choose save → choose Sim → rip.
 *
 * The rip result is handed back as ordinary files (an OBJ + skin PNG), so the
 * rest of the app treats it exactly like a model the user loaded themselves:
 * same parts list, same "Use as starting head".
 */
import {
  canPickFolders,
  filesFolder,
  forgetFolders,
  gameSources,
  checkGameFolder,
  isUserFolder,
  modSources,
  pickFolder,
  rememberedFolder,
  saveFiles,
  type Folder,
  type FolderKind,
} from './ripper/folders';
import { GameFiles } from './ripper/gameFiles';
import { listTones, type ToneSwatch } from './ripper/tones';
import type { Img } from './ripper/textures';
import { fileSource } from './ripper/dbpf';
import { toObj } from './ripper/obj';
import { ripHead, type RipReport } from './ripper/rip';
import { ageName, isHuman, readSave, simName, type SaveSim } from './ripper/save';

/** Babies are an object in The Sims 4, with no CAS head to rip. */
const BABY = 0x1;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/**
 * What the Skintone card needs to rebuild an uploaded Sim's skin for any
 * skintone and brightness without ripping again.
 */
export interface SkinKit {
  files: GameFiles;
  details: Img | null;
  /** The Sim's own eye colour, kept on top whatever skintone is picked. */
  eyes: Img | null;
  age: number;
  gender: number;
  /** The Sim's own skintone and brightness shift. */
  toneId: string;
  shift: number;
  /** Every skintone in the game and CC (read in the background). */
  tones: Promise<ToneSwatch[]>;
}

const toneLists = new WeakMap<GameFiles, Promise<ToneSwatch[]>>();
function tonesOf(g: GameFiles): Promise<ToneSwatch[]> {
  let p = toneLists.get(g);
  if (!p) toneLists.set(g, (p = listTones(g)));
  return p;
}

export function setupRipper(onRipped: (files: File[], report: RipReport, kit: SkinKit) => Promise<void>): { openMods: (say: (m: string) => void) => Promise<GameFiles | null> } {
  const dialog = $<HTMLDialogElement>('ripDialog');
  const progress = $('ripProgress');
  const goBtn = $<HTMLButtonElement>('ripGo');
  const folders: Record<FolderKind, Folder | null> = { game: null, user: null };
  const reconnect: Partial<Record<FolderKind, () => Promise<Folder | null>>> = {};
  let files: GameFiles | null = null;
  let modsOnly: { folder: Folder; files: GameFiles } | null = null;
  let sims: SaveSim[] = [];
  let chosen: SaveSim | null = null;
  let busy = false;

  const say = (msg: string, bad = false) => {
    progress.textContent = msg;
    progress.classList.toggle('bad', bad);
  };
  const status = (kind: FolderKind, text: string, cls: '' | 'ok' | 'bad') => {
    const el = $(kind === 'game' ? 'gameFolderStatus' : 'userFolderStatus');
    el.textContent = text;
    el.className = cls;
    el.closest('.rip-step')!.classList.toggle('done', cls === 'ok');
  };

  async function useFolder(kind: FolderKind, f: Folder): Promise<void> {
    let label = f.name;
    if (kind === 'game') {
      status(kind, 'Checking…', '');
      const check = await checkGameFolder(f);
      if (!check.ok) {
        folders.game = null;
        status(kind, check.why, 'bad');
        return;
      }
      label = `${f.name} · base game${check.packs ? ` + ${check.packs} packs` : ''}`;
    } else if (!(await isUserFolder(f))) {
      status(kind, `“${f.name}” has no saves folder. Pick Documents\\Electronic Arts\\The Sims 4.`, 'bad');
      return;
    }
    folders[kind] = f;
    files = null; // re-index if folders change
    modsOnly = null;
    status(kind, `✓ ${label}`, 'ok');
    $('forgetFolders').hidden = false;
    if (folders.game && folders.user) await loadSaves();
  }

  async function choose(kind: FolderKind): Promise<void> {
    try {
      const again = reconnect[kind];
      if (again) {
        delete reconnect[kind];
        const f = await again();
        if (f) return useFolder(kind, f);
      }
      if (canPickFolders()) await useFolder(kind, await pickFolder(kind));
      else $<HTMLInputElement>(kind === 'game' ? 'pickGameFallback' : 'pickUserFallback').click();
    } catch (e) {
      if ((e as DOMException).name !== 'AbortError') say(`Couldn't open that folder: ${(e as Error).message}`, true);
    }
  }

  $('pickGame').onclick = () => choose('game');
  $('pickUser').onclick = () => choose('user');
  for (const kind of ['game', 'user'] as const) {
    const input = $<HTMLInputElement>(kind === 'game' ? 'pickGameFallback' : 'pickUserFallback');
    input.onchange = () => input.files?.length && useFolder(kind, filesFolder(input.files));
  }
  $('forgetFolders').onclick = async () => {
    await forgetFolders();
    folders.game = folders.user = null;
    files = modsOnly = null;
    status('game', 'Forgotten. Choose the game folder again.', '');
    status('user', 'Forgotten. Choose your Sims 4 folder again.', '');
    $('simStep').hidden = true;
    $('forgetFolders').hidden = true;
    goBtn.disabled = true;
  };

  // ---- Saves and Sims --------------------------------------------------------------------
  async function loadSaves(): Promise<void> {
    const list = await saveFiles(folders.user!);
    const select = $<HTMLSelectElement>('saveSelect');
    if (!list.length) {
      say('No saves found in that folder.', true);
      return;
    }
    select.replaceChildren(
      ...list.map((s, i) => Object.assign(document.createElement('option'), { value: String(i), textContent: `${s.name} · ${new Date(s.modified).toLocaleDateString()}` })),
    );
    select.onchange = () => loadSims(list[Number(select.value)].file);
    $('simStep').hidden = false;
    await loadSims(list[0].file);
  }

  async function loadSims(file: File): Promise<void> {
    say('Reading save…');
    try {
      const save = await readSave(fileSource(file));
      // Only Sims from households the player made: no premade families or townies.
      sims = save.sims
        .filter((s) => s.custom && isHuman(s) && s.age !== BABY)
        .sort((a, b) => a.household.localeCompare(b.household) || simName(a).localeCompare(simName(b)));
      chosen = sims.length === 1 ? sims[0] : null;
      goBtn.disabled = !chosen;
      renderSims();
      say(
        sims.length
          ? `${save.name}: ${sims.length} of your Sims.`
          : `${save.name} has no households you created. Premade families and townies are hidden.`,
        !sims.length,
      );
    } catch (e) {
      say(`Couldn't read that save: ${(e as Error).message}`, true);
    }
  }

  function renderSims(): void {
    const q = $<HTMLInputElement>('simSearch').value.trim().toLowerCase();
    const shown = sims.filter((s) => !q || `${simName(s)} ${s.household}`.toLowerCase().includes(q)).slice(0, 300);
    $('simList').replaceChildren(
      ...shown.map((s) => {
        const li = document.createElement('li');
        li.classList.toggle('on', s === chosen);
        li.innerHTML = '<span></span><small></small>';
        li.firstElementChild!.textContent = simName(s);
        li.lastElementChild!.textContent = [ageName(s), s.household].filter(Boolean).join(' · ');
        li.onclick = () => {
          chosen = s;
          goBtn.disabled = busy;
          renderSims();
        };
        li.ondblclick = () => rip();
        return li;
      }),
    );
  }
  $('simSearch').oninput = renderSims;

  // ---- Rip -------------------------------------------------------------------------------
  async function rip(): Promise<void> {
    if (!chosen || busy) return;
    busy = true;
    goBtn.disabled = true;
    try {
      if (!files) {
        say('Finding game files…');
        const sources = [...(await gameSources(folders.game!)), ...(await modSources(folders.user!))];
        files = await GameFiles.load(sources, (done, total) => say(`Reading game files… ${done} / ${total}`));
        if (!files.packages.length) throw new Error('No game packages could be read from the game folder.');
        if (files.failed.length) console.warn('Unreadable packages:', files.failed);
      }
      const sim = chosen;
      const result = await ripHead(files, sim, (m) => say(`${simName(sim)}: ${m.toLowerCase()}…`));
      const base = simName(sim).replace(/[^\w-]+/g, '_');
      const out = [new File([toObj(result.meshes)], `${base}_head.obj`, { type: 'text/plain' })];
      if (result.skin) {
        const canvas = document.createElement('canvas');
        canvas.width = result.skin.width;
        canvas.height = result.skin.height;
        canvas.getContext('2d')!.putImageData(new ImageData(result.skin.rgba as Uint8ClampedArray<ArrayBuffer>, result.skin.width, result.skin.height), 0, 0);
        const png = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('PNG encode failed'))), 'image/png'));
        out.push(new File([png], `${base}_skin.png`, { type: 'image/png' }));
      }
      if (result.lashLine) out.push(new File([JSON.stringify(result.lashLine)], `${base}_lashline.json`, { type: 'application/json' }));
      if (result.brows) {
        const c = document.createElement('canvas');
        c.width = result.brows.width;
        c.height = result.brows.height;
        c.getContext('2d')!.putImageData(new ImageData(result.brows.rgba as Uint8ClampedArray<ArrayBuffer>, result.brows.width, result.brows.height), 0, 0);
        const png = await new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('PNG encode failed'))), 'image/png'));
        out.push(new File([png], `${base}_brows.png`, { type: 'image/png' }));
      }
      await onRipped(out, result.report, {
        files,
        details: result.details,
        eyes: result.eyes,
        age: result.age,
        gender: result.gender,
        toneId: sim.skinTone,
        shift: sim.skinToneShift,
        tones: tonesOf(files),
      });
      say('');
      dialog.close();
    } catch (e) {
      // Don't keep a bad index around: the next try re-reads the folders.
      if (/game files/.test((e as Error).message)) files = null;
      say((e as Error).message, true);
    } finally {
      busy = false;
      goBtn.disabled = !chosen;
    }
  }
  goBtn.onclick = rip;

  // ---- Mods only, for trying on CC --------------------------------------------------------
  /** The game + CC index if a Sim was loaded, else just the Mods folder (quicker, and no game folder needed). */
  async function openMods(tell: (m: string) => void): Promise<GameFiles | null> {
    if (files) return files;
    let f = folders.user;
    if (!f) {
      if (!canPickFolders()) throw new Error('this browser can only open folders from Load Sim. Use “Open a .package” here instead.');
      const known = await rememberedFolder('user');
      f = (known && (await known.reconnect())) ?? (await pickFolder('user'));
      if (!(await f.has(['Mods']))) throw new Error(`“${f.name}” has no Mods folder. Pick Documents\\Electronic Arts\\The Sims 4.`);
      if (await isUserFolder(f)) await useFolder('user', f);
    }
    if (modsOnly?.folder === f) return modsOnly.files;
    tell('Finding CC…');
    const g = await GameFiles.load(await modSources(f), (d, t) => tell(`Opening packages… ${d} / ${t}`));
    modsOnly = { folder: f, files: g };
    return g;
  }

  // ---- Opening ---------------------------------------------------------------------------
  $('openRipper').onclick = async () => {
    dialog.showModal();
    if (folders.game && folders.user) return;
    for (const kind of ['game', 'user'] as const) {
      if (folders[kind]) continue;
      const r = await rememberedFolder(kind);
      if (!r) continue;
      if (r.ready) {
        const f = await r.reconnect();
        if (f) await useFolder(kind, f);
      } else {
        reconnect[kind] = r.reconnect;
        status(kind, `Click “Choose…” to reconnect “${r.name}”.`, '');
      }
    }
  };
  return { openMods };
}

/** Small HTML summary of a rip for the Your Sim card. */
export function renderReport(el: HTMLElement, r: RipReport, downloads: File[]): void {
  el.replaceChildren();
  const h = document.createElement('h4');
  h.textContent = r.sim;
  el.append(h);
  if (r.skintone) {
    const t = document.createElement('div');
    t.className = 'tone';
    const sw = document.createElement('span');
    sw.className = 'sw';
    sw.style.background = r.skintone.swatch ?? '#ccc';
    const label = document.createElement('span');
    label.innerHTML = 'Skintone <span class="src"></span><br><small></small>';
    const src = label.querySelector('.src')!;
    src.textContent = r.skintone.cc ? r.skintone.source : 'Base game';
    src.classList.toggle('cc', r.skintone.cc);
    label.querySelector('small')!.textContent = `id ${r.skintone.id} · overlay hue ${r.skintone.hue}, sat ${r.skintone.saturation}, opacity ${r.skintone.opacity}`;
    t.append(sw, label);
    el.append(t);
  }
  const morph = document.createElement('div');
  morph.textContent = `Sculpts ${r.sculpts.applied}/${r.sculpts.total} · Face sliders ${r.sliders.applied}/${r.sliders.total}`;
  el.append(morph);
  const ul = document.createElement('ul');
  // Group repeats (a Sim can use dozens of sliders from one CC file).
  const groups = new Map<string, { what: string; source: string; cc: boolean; n: number }>();
  for (const c of r.credits.filter((c) => c.what !== 'Skintone')) {
    const source = c.cc ? c.source.replace(/^CC: /, '') : 'base game';
    const k = `${c.what}|${source}`;
    const g = groups.get(k) ?? { what: c.what, source, cc: c.cc, n: 0 };
    g.n++;
    groups.set(k, g);
  }
  for (const g of groups.values()) {
    const li = document.createElement('li');
    li.textContent = `${g.what}${g.n > 1 ? ` ×${g.n}` : ''}: ${g.cc ? 'CC ' : ''}${g.source}`;
    if (g.cc) li.className = 'src cc';
    ul.append(li);
  }
  for (const n of r.notes) {
    const li = document.createElement('li');
    li.className = 'warn';
    li.textContent = n;
    ul.append(li);
  }
  el.append(ul);
  const dl = document.createElement('div');
  dl.className = 'dl';
  for (const f of downloads) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    a.textContent = `⬇ ${f.name}`;
    a.style.marginRight = '10px';
    dl.append(a);
  }
  el.append(dl);
  el.hidden = false;
}
