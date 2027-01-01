# Bareface

A makeup painter for The Sims 4.

**Live:** <https://adilm1901.github.io/makeup-painter/>

This repo also holds the landing page at <https://adilm1901.github.io/>
(`index.html` and `landing/`). The painter's page is `makeup-painter/index.html`.
The deploy also builds CognaTree from [its own repo](https://github.com/adilm1901/cognatree)
and puts it at `/cognatree/`. After changing CognaTree, run the deploy again from the
Actions tab.

Paint makeup and skin details straight onto a 3D Sims 4 head in your browser,
then download them as a `.package` of Create-a-Sim custom content.

- **Opens on a practice head**, so you can start painting straight away. It's an
  original model, not EA's, so its texture layout isn't the game's: load your own
  Sim before painting anything you want to wear in game (Export reminds you).
- **Works on phones**: paint with one finger, pinch to zoom, drag beside the head
  (or press Turn) to turn it. Loading a Sim needs the computer you play on.
- **Draw brows** one hair at a time or with the brush. They export to the Eyebrows
  slot in Create-a-Sim. A loaded Sim's own brows show faintly as a guide.
- **Move** anything you've painted: click a piece (or take the whole layer), then
  drag, resize or turn it. Mirror moves the matching piece too.
- **Fine detail**: paint at 2048x4096. Exports are 1024x2048, the game's own size,
  unless you choose HQ for a game with an HQ mod.
- **Paint** lipstick, eyeshadow, eyeliner, blush, face paint, freckles, beauty
  marks and skin details. Each category has up to 4 layers (opacity, show/hide,
  merge down, merge all) and uses the game's own blends, stacked in the game's
  order, with your Sim's eyebrows in their in-game place.
- **Colours:** palettes, a colour mixer with lighter and darker shades, a
  dropper that picks from the head, and up to 18 saved Custom colours.
- **Upload your Sim**: point it at your game and saves folders and it rebuilds
  one of your households' Sims' heads (sliders, skintone, eye colour, CC), so
  you paint on the face you'll actually wear it on.
- **Lash tech** (practice head or uploaded Sims): place single, dual, triple or wispy lash
  clusters, with a preview that snaps to the upper or lower lash line. Set length,
  thickness (thickest at the base), angle, curl and colour, build up to 6 rows
  at their own heights, and adjust or remove clusters one by one. Mirror works
  on both eyes at once. They export as one eye accessory.
- **Try on installed CC:** open your Mods folder or a single `.package` and wear
  its makeup and skin details in the 3D view, with their own in-game blend. A
  reference only: nothing is copied into your layers or exports.
- **Lighting:** brightness, shadows and warmth sliders, to match the light you
  see in game. They never change exported colours.
- **Move around freely:** drag empty space to move, right-drag to turn around
  whatever you're looking at, scroll to zoom towards the pointer.
- **Export**: every painted layer becomes its own CAS item in one `.package`,
  with a rendered thumbnail, the right slot, and a shine finish for lipstick
  and eyeshadow.

It's a static website: no server, no account, no uploads. Game files and saves
are read inside your browser and never leave your computer.

> Unofficial fan tool. Not made or endorsed by Electronic Arts or Maxis. The
> app contains no EA game files: it reads your own installed copy.

## Using the exported items in game

1. Put the downloaded `.package` in
   `Documents\Electronic Arts\The Sims 4\Mods`.
2. In game: **Game Options → Other → Enable Custom Content and Mods**, then
   restart the game.
3. Find the items in Create-a-Sim under their slot (Lipstick, Blush, Skin
   Details…). They're for teens to elders, all genders.
4. Lashes are under **Accessories → Glasses**, for teens to elders of the
   uploaded Sim's frame (feminine or masculine), like most CC lashes. Being
   in the glasses slot, they can't be worn with glasses.

Each export gets new ids, so exporting again adds new items and never replaces
older ones. Delete old packages from Mods yourself.

## Running it

You need [Node.js](https://nodejs.org) 22 (or 20.19+).

```powershell
npm install
npm run dev
```

Then open <http://localhost:5173/makeup-painter/>.

## Launching it as a website

```powershell
npm run build
```

This type-checks and writes the finished site to `dist/`: about 1 MB of
static files. Upload the contents of `dist/` to any static host: GitHub Pages,
Netlify, Cloudflare Pages, or any web server. Paths are relative, so it also
works from a sub-folder (like `username.github.io/makeup-painter/`).

This repo deploys itself: `.github/workflows/deploy.yml` builds and publishes
`dist/` to GitHub Pages on every push to `main` (one-time setup: **Settings →
Pages → Source: GitHub Actions**).

To try the built site locally first:

```powershell
npm run preview
```

**Browsers:** Chrome and Edge work best. They can open your game and saves
folders directly and remember them. Firefox and Safari fall back to a
folder-upload box, which works but is slower on large Mods folders.

## Tweaking the look

These are the files to edit. The dev server (`npm run dev`) reloads the page
when you save one.

> **Save your work first:** a reload clears painted layers (only the head is
> kept). Export or download PNGs before editing files.

| What | Where |
|---|---|
| How each blend looks in the preview (sheerness, softness, ink, etc.) | `TUNING` in `src/blendModes.ts`. Example: `lipCover` = lipstick's maximum coverage, `lipFade` = how fast soft edges fade |
| Blend names and descriptions | `BLEND_MODES` in `src/blendModes.ts` |
| Categories and their default blends | `LAYER_DEFS` in `src/config.ts` |
| Drawing order on the head | Follows each category's in-game sort layer (`src/data/caspTemplates.json`); brows are `BROWS_SORT_LAYER` in `src/skinMaterial.ts` |
| Layers per category | `MAX_SUBS` in `src/layers.ts` |
| Colour palettes in the picker | `PALETTES` in `src/palettes.ts` (Custom's limit: `CUSTOM_MAX`) |
| Shades strip in the colour mixer | `draw()` in `src/colourPicker.ts` |
| Shine finishes offered at export | `FINISHES` in `src/pack/makeup.ts` (`tools/lipShine.ts` lists EA's shine map ids) |
| CAS slot settings (sort order, tags, ages) | `src/data/caspTemplates.json`, generated by `tools/buildCaspTemplates.ts` |
| Lash cluster shapes (fan spread, strand lengths) | `PRESETS` in `src/lashes/lashGeometry.ts` |
| Lash widths, base length, curl | `TIP_WIDTH`, `ROOT_WIDTH`, `THICK_EXTRA`, `THICK_FADE`, `BASE_LENGTH`, `pitch` in `src/lashes/lashGeometry.ts` |
| How steeply lashes leave each lid, how they follow the face | `ROOT_FLATTER`, `LOWER_FLATTER`, `followAt` in `src/lashes/lashSheet.ts` |
| Lash slider ranges | `#lashCard` in `makeup-painter/index.html` (row heights: `MAX_HEIGHT` in `src/lashes/lashMode.ts`) |
| Default lighting | `GAME_LIGHT` in `src/lighting.ts` |
| Colours, spacing, fonts | `src/style.css` (theme colours are the variables at the top) |
| Phone layout | The `max-width: 760px` block in `src/style.css` |
| The practice head's face shape | `MORPHS` in `tools/buildHead.py`, then run it to rewrite `src/data/head.json` |
| The practice head's eyes and lips | `src/defaultHead.ts` |

The blend maths lives in `BLEND_GLSL` (the head's shader) in
`src/blendModes.ts`, which reads the `TUNING` numbers, so changing a number is
usually all you need.

## Developer tools

`tools/` holds Node scripts used to research the game's formats and test the
exporter: CAS part round-trips, texture encoding, surveys. Run them with
`npx tsx tools/<name>.ts`. They read the game from `C:\Games\The Sims 4` and
your docs folder, so edit those paths for another machine. They're not part
of the website.

`public/local/` is a git-ignored drop folder for files from your own game,
such as a base head mesh for the dev server. The build leaves it out, so EA
files never end up in `dist/`.

## Credits

The practice head is built from the [MakeHuman](http://www.makehumancommunity.org)
base mesh and morph targets, released as CC0. No EA files are used in it.
So its lashes fit in game, `src/lashes/defaultLids.ts` lists where the 17 or 18 lash
roots sit on a default head: measurements only, no mesh or texture.

## How it works (short version)

- **Rendering:** Three.js. Each layer is a 1024×2048 canvas in the head's UV
  space, the same atlas EA's makeup uses, blended in a shader.
- **Sim upload:** reads the game's DBPF packages and your save in the browser,
  then rebuilds the head from its parts, sliders, bones and skintone
  (`src/ripper/`).
- **Export:** writes the same resources Sims 4 Studio does
  (`src/pack/`): a CAS part (`casp.ts`, checked byte-for-byte against all
  163,600 CAS parts in a full install), an LRLE texture (`lrle.ts`), alpha JPEG
  thumbnails (`thumbnail.ts`) and the DBPF package itself (`dbpf.ts`).
- **Lashes:** the ripper finds the front edge of each upper and lower lid from the head
  mesh's eyelid bone weights (`src/ripper/lashLine.ts`) and saves it as
  `<name>_lashline.json`. Each row on each
  eye is one curved sheet pinned to that line, with the clusters painted on its
  own patch of texture (`src/lashes/lashSheet.ts`), like other CC lashes.
  An older format with one 3D ribbon per lash is kept, unused, in
  `src/lashes/ribbonExport.ts`. The export (`src/lashes/lashExport.ts`)
  writes a skinned mesh (`src/pack/geom.ts`, EA's SimGlass format) weighted to
  the eyelid bones so lashes blink, an RLE2 texture (`src/pack/rle2.ts`) and a
  region map.
