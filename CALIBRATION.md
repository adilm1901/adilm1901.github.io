# Blend calibration test

**Goal:** check how each CAS part `CompositionMethod` (0–4) actually looks in-game,
so the painter's preview matches the game. The app already auto-assigns a method per
layer (lipstick m4, eyeshadow/blush m2, liner/face paint/freckles/marks m0, skin
detail m3). Method 0 is exact; 1–4 are approximations tuned in `src/blendModes.ts`.

**Time:** about 45 minutes. **You need:** Sims 4 Studio (S4S), the game, and the dev
server running (`npm run dev`). Open the calibration page at
<http://localhost:5173/calibrate.html>.

> S4S menu labels vary between versions. If a label below doesn't match yours, look
> for the closest equivalent. The field names that matter are `CompositionMethod`
> and the diffuse texture.

---

## 1. Confirm the texture size (also closes a Phase 0 question)

1. In S4S, start a **CAS Standalone** project and pick any base-game **blush**.
2. On the **Studio** tab, **export** its texture and check the PNG's pixel size.
3. If it is not **1024×2048**, change `TEX_W` / `TEX_H` in `src/config.ts` to match.
   The calibration page shows the size it will produce.

> If you use an HQ texture mod, test without it first. HQ textures change the size.

## 2. Make five test packages in S4S

Make **five separate** standalone items, one per method. The steps are the same each time:

1. **CAS Standalone** → pick the same base-game blush → save as `CAL_m0.package`
   (then `CAL_m1`, `CAL_m2`, `CAL_m3`, `CAL_m4`).
2. **Studio** tab → **import** `calibration.png` (from step 1 on the calibration page)
   as the texture.
3. **Warehouse** tab → select the **CAS Part** resource → set `CompositionMethod`
   to the package's number (0, 1, 2, 3 or 4) → commit/apply → save.
4. To tell them apart in CAS, give each a different swatch colour on the Studio tab if
   your S4S version allows it, e.g. m0 red, m1 purple, m2 green, m3 blue, m4 yellow. Write down
   which is which.

Leave every other field as it was cloned, especially `SortLayer`, so the only
difference between the five packages is the method.

## 3. Photograph them in CAS

1. Put the five packages in `Documents/Electronic Arts/The Sims 4/Mods/` and make sure
   custom content is enabled in game options.
2. In CAS, use a young adult female Sim with **no other makeup and no skin details**.
3. For each skintone (a **fair**, a **medium** and a **deep** base-game tone), and for
   each of the five blushes:
   - zoom the camera to the face, front view, the same zoom every time;
   - take a screenshot (`C` in-game; files go to `Documents/Electronic Arts/The Sims 4/Screenshots`).

That's 15 screenshots. Name them like `m3_deep.png`.

## 4. Compare and record

On the calibration page:

1. **Step 3:** load the screenshots. Click one to see it full size.
2. **Step 2:** first compare each method with its **App m0–m4** column (the
   app's current preview). If it's off, find the textbook column that behaves the same way. Judge by *behaviour*, not
   exact colour, because CAS lighting tints everything:
   - Does the **50% grey** patch disappear? → Overlay or Soft light.
   - Does **white** disappear and everything darken? → Multiply.
   - Do patches look identical on every skintone? → Normal.
   - On deep skin, is the **Liner** patch still near-black? (Normal: yes. Overlay: no.)
   - Does the **alpha ramp** (bottom row) fade evenly?
3. **Step 4:** pick the matching model for each method, add notes, click **Copy result**,
   and paste it into the chat.

If no column matches a method, choose "None match" and describe what you see. The
screenshots themselves help a lot here.

## What happens next

The result decides:

- which method each layer type exports with (Simple mode = the "exact colour" method,
  Studio adaptive = the skin-relative one);
- the blend maths in `src/skintone.ts`, which drives both the preview shader and the exporter;
- what Studio mode's texture and swatch parts need to encode.

The five S4S packages also become **reference packages** for the Phase 3 `.package`
writer. Our writer's output should match them byte-for-byte in structure.
