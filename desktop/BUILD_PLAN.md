> **SUPERSEDED FOR NEW WORK (3 Dec 2026): follow `desktop/BUILD_PLAN_V2.md`.** This v1 file is still the code map (§2) and
> working method (§3), but its checklist is finished — do NOT notify the owner or disable the scheduled task because of
> v1. Only BUILD_PLAN_V2.md's checklist decides when the work is 100% done.

# Lumora Film for Windows & Mac — build plan and checklist

This file is the single source of truth for building the desktop app. Scheduled sessions read it,
build the next unchecked items, tick them off and push. **Keep it up to date in every run.**

Owner: julian-ymo (repo `julian-ymo/Film-Desk`, branch **`desktop-app`** — never push to `main`).
Approved design (clickable mockup, owner's private artifact): https://claude.ai/artifact/HKi5KuKTMX3p4QRHFW3U3o
Version: **1.3.0** (`desktop/package.json`). Timezone of the owner: Asia/Dubai.

---

## 1. What we are building

A real desktop app that looks and works like the mockup — **not** the web editor in a window.
Four modules in a top bar (like Lightroom): **Import · Q Menu · Pro Edit · Export**, Lumora logo at the left.
Dark grey professional look, Lumora amber accent `#F2A33A` (tokens are in `ui/desk.css`).

### Import & Library
- Left panel "LIBRARY · All photos (count)", then "IMPORT FROM": memory cards / USB drives (auto-detected,
  icon + EJECT tag), Pictures, Downloads, Desktop, "Choose folder…", and a drop zone (drag & drop anywhere).
- Source view: grid of the card/folder's photos (RAW shows its embedded JPEG preview), tick boxes, Select all,
  sort Newest/Oldest, filter All / RAW only / JPG only, photos already in the library shown dimmed "IMPORTED".
- Import options (right): Copy to library (originals copied to Pictures/Lumora Film/Originals/<date>) vs Use in
  place · Apply recipe while importing (dropdown of recipes, incl. the owner's "Catnip") · Skip photos already
  imported · RAW + JPG pairs: import the RAW only · Eject card when done · big "Import N photos" button.
  After import → switch to Library with the new photos selected.
- Library view: all photos, click = select (shift = range, Ctrl/Cmd+A = all), double-click = open in Q Menu.
  Edited photos show an amber tag with the film code; RAW tag.
  Right panel: **Copy edits** (Ctrl+C, from the selected edited photo, tag "COPIED"), **Paste edits** (Ctrl+V) to
  the selection with ticks for which parts (Film simulation, Q Menu settings, Pro Light & Effects, Pro Colour & HSL,
  Curve, Detail, Crop — use `M.PASTE_PARTS`), **Reset** (Ctrl+R) with an Undo toast, Remove from library (Undo),
  Apply recipe to selection, **Export selected**: quick presets (JPG Full, JPG Small, Instagram, PNG Full) +
  "Export N photos" (saves straight into the export folder, progress) + "More export settings…" (→ Export module).

### Q Menu (editor)
- Left panel tabs **Film Simulation** (all 20 sims with live thumbnails of this photo, code, selected = amber)
  and **My Recipes** (saved recipes with summary; click applies; "+ Save current as recipe"; delete).
- Centre: photo preview, Before/After button, Undo/Redo, Reset, caption (file · film · DR · WB), filmstrip of the
  library at the bottom (click switches photo).
- Right panel: collapsible sections like Pro Edit (▾/▸, grey summary when closed, amber **Reset** on a changed
  section, ↺ on each changed slider, double-click a slider resets):
  Film Simulation (Strength) · Exposure & Tone (Exposure ⅓ EV, Dynamic Range DR100/200/400, D-Range Priority
  Off/Weak/Strong/Auto, Highlight, Shadow — DR/H/S locked while D-Range Priority is on) · **White Balance =
  the app's box**: amber-bordered box "White Bal. · preset · Kelvin · shift", scrolling round preset buttons
  (As Shot, Auto, Daylight, Shade, Fluor. 1–3, Incand., Underwater, Kelvin), Kelvin slider when Kelvin,
  dotted B/Y/C/R shift grid (click to place dot) + "WB SHIFT" R and B − value + steppers + words ("Centre",
  "Red 2 · Yellow 1"), Reset and amber Done · Color (Color, Color Chrome, CC FX Blue) · Grain (Off, Weak·S,
  Weak·L, Strong·S, Strong·L) · Detail (Sharpness, High ISO NR, Clarity) · Monochrome (WC, MG; only for B&W
  films) · Smooth Skin. "Reset all" at the top, "Save as recipe" at the bottom.

### Pro Edit (editor)
Right panel, top to bottom: histogram + EXIF (ISO · focal · f/ · shutter), then sections:
1. **Crop & Straighten** — ratio pills (Free, Original, 1:1, 4:5, 3:2, 2:3, 16:9, 9:16, 65:24), straighten ruler,
   Auto level, Rotate 90°, Flip, W/H swap; crop frame with handles drawn on the photo while open.
2. **Perspective** — Upright Off/Auto/Level/Vertical/Full (+ later **Subject**), Vertical, Horizontal, Rotate,
   Aspect, Scale, Offset X/Y, Grid toggle. *(engine addition)*
3. **Subject Perspective** — select Subject (AI) / Face (AI) / Brush, red overlay; Turn L/R, Tilt fwd/back, Lean,
   Width, Height, Edge softness, **Protect background**; small amounts only (≈10–15°), mesh warp with feathered
   falloff, no hole filling. *(AI stage)*
4. **Masking (Selection)** — create: Select Subject, Select Sky, Select Background (AI), Brush, Linear Gradient,
   Radial Gradient, Color Range, Luminance Range; list with Invert / show-hide / delete; Show overlay (red);
   per-mask Exposure, Contrast, Highlights, Shadows, Temp, Saturation, Clarity. *(engine addition; AI ones in AI stage)*
5. **Light** — Exposure, Contrast, Highlights, Shadows, Whites, Blacks (Auto button).
6. **Color** — Temp, Tint (coloured tracks), Vibrance, Saturation.
7. **Color Mixer (HSL)** — 8 colour dots, Hue / Sat / Lum sliders for the chosen colour.
8. **Tone Curve** — the web editor's YRGB curve + intensity + Soft Clip (reuse `app-curvecrop.js`).
9. **Color Grading** — Shadows / Midtones / Highlights wheels (click to place) + Blending. *(engine addition)*
10. **Effects** — Glow (+ style Glow/Halation/Mist, Threshold, Size, Warmth), Vignette, Grain, Fade.
11. **Detail** — Sharpening, Noise reduction, Clarity, Texture *(Texture = engine addition)*.
Every section: Reset; every slider: ↺ + double-click reset. Before/After, Undo/Redo (Ctrl+Z / Ctrl+Shift+Z).

### Export (Lightroom-style)
Left: presets (JPG Full, JPG Small, Instagram, PNG Full — built-ins only, **no user presets**) and the photos
being exported (selection from Library, or the open photo). Middle: two columns of collapsible cards:
Export Location (folder = Pictures/Lumora Film by default + Choose…, "Put in subfolder <date>", If file exists:
new name / overwrite / skip) · File Naming (Custom name – sequence / Original name / Date – sequence, custom
text, start number, live example) · File Settings (JPEG / PNG / WebP, quality, limit file size MB) · Image
Sizing (Full / Long edge / Short edge / Megapixels / % with value; never enlarges) · Output Sharpening
(Off/Screen/Matte/Glossy + Low/Standard/High) · Metadata (All / Copyright only / None, camera info, remove
location, embed Lumora recipe, copyright text) · Watermark & Film Border (watermark text, 9 positions, size,
opacity, colour; film border with the settings caption) · After Export (Show in folder / Do nothing).
Bottom bar: summary (count · format · size · ≈MB) · Cancel · **Export N photos** with progress, then
"Exported — Show in folder". Files are written directly into the folder (no ZIP). Colour space: sRGB only
(the engine is sRGB; Display P3 adds nothing — tell the owner if asked).

### App
- Auto-update (done in `main.js`): Windows downloads + "Restart to update"; Mac shows Download.
- "Open with Lumora Film", drag & drop, File menu (Open Photos Ctrl+O, Open Exports Folder), Help (website, updates).
- Logo = Lumora "Viewfinder" (`icon-lumora.svg` from the web build).

---

## 2. How the code is organised (read before coding)

- `desktop/main.js` — Electron main. Serves `app://lumora/`: `/web/<f>` → web build; any other path → `desktop/ui/<f>`
  first, then the web build. `/__src/<id>` and `/__preview/<id>` stream files found on cards/folders.
  IPC (exposed in `preload.js` as `window.lumoraDesktop`): `listSources`, `scan(root)`, `chooseFolder`, `eject(root)`,
  `copyOriginals(ids)`, `defaultExportDir`, `chooseExportDir`, `saveFile({dir, subfolder, name, ifExists, bytes})`,
  `showItem(path)`, `openPath`, `openExportsFolder`, `version`, `checkForUpdates`.
- The **web build** (gh-pages branch, copied to `desktop/web/` by the workflow) is the engine:
  `model.js` (FDM = `M`: params, `M.defaults()`, `M.Q_SETTINGS`, `M.PRO_SLIDERS`, `M.GLOW_*`, `M.PASTE_PARTS`,
  `M.BUILT_IN_PRESETS`, `M.exportDefaults()`, `M.targetSize`, crop helpers…), `engine.js` (FDE render pipeline),
  `worker.js`, `raw.js` (LibRaw wasm), `files.js` (EXIF, zip), `app-core.js` (S state, DB IndexedDB, LS, W workers,
  `h()`, toast with Undo, dialogs, `live()/runLive()`, decode helpers), `app-vm.js` (all the logic: `importFiles`,
  `openItem`, `updateParams/commit/change/undo/redo`, `copyEdits/pasteToSelection/resetSelection/removeSelection`
  with Undo, recipes, `exportOne(item, params, stats, settings, name)` → `{blob, name, w, h}`, crop helpers
  `setCropRatio/rotateCrop/flipCrop/swapCropRatio/resetCrop`), `app-curvecrop.js` (crop overlay `cropView()`,
  `straightenRuler()`, curve `graph()`, `editSection()`, `softClipSection()`, `drawCrop`, `drawGraph`, `dragEnded`).
- **Do NOT load** the web's `app-ui.js` / `app-pages.js`. The desktop UI replaces them and must define the globals
  that app-core / app-vm / app-curvecrop call: `render`, `refreshEditor`, `updateStudioCell(id)`, `drawPreview`,
  `updateBusy`, `EL` ({preview, orig, cropPhoto, cropOverlay}), `PANEL_FRACTION`, `appEl`, `previewArea`, `pickFiles`.
  Also keep an `<input id="file">` whose `accept` gets `'image/*,' + RAW_ACCEPT` after `loadStudio()` (main.js waits
  for that before handing "Open with" files to `importFiles`).
- The web's CSS lives inside the web `index.html`; the desktop page injects it (fetch `/web/index.html`, copy its
  `<style>` into `<head>` before `desk.css`) so the reused curve/crop widgets look right.
- Editor modes: crop overlay = `S.tab = 'Crop'` (VM renders the uncropped photo); curve histogram = `S.curveMode = true`.
  Set them from which Pro sections are open, then `requestRender()`.
- Desktop UI files (in `desktop/ui/`): `index.html` (**active since 2026-12-01**; it shadows the web `index.html`),
  `desk.css`, `desk-base.js` (state `D`, header, `render()`, `dSlider`/`dSection`/seg/pills/tick helpers, preview,
  filmstrip, `deskEditorModes()`), `desk-import.js` (sources, import, Library), `desk-editor.js` (editor frame),
  `desk-qmenu.js`, `desk-pro.js`, `desk-export.js` (Export module + `deskExportItems()` / `deskExportOne()` pipeline
  with film border), `desk-main.js` (boot, shortcuts, `deskMenu()` for the Edit menu).
- The previous web editor is still reachable from **View › Classic Editor** (`app://lumora/web/index.html`, same
  Library). Remove that menu item in the Finish stage once the owner is happy with the new interface.
- Desktop-only settings live in localStorage under `fd.desk.*` (export location/naming/border: `desk.export`,
  import options: `desk.import`, open sections: `desk.open`, paste parts: `desk.pasteParts`).
- Test harness used by the runs: a Python static server mapping paths like `main.js` (`/web/…`, `/__src/<n>`,
  `/__preview/<n>`, else `ui/` then `web/`), a stub `window.lumoraDesktop` added with Playwright `add_init_script`,
  and a fake card of PIL-made JPEGs. Rebuild it in the scratchpad each run (it is not committed).
- Engine additions (perspective, colour grading, texture, masks, subject warp) live in `desktop/ui/engine-desk.js`
  (loaded after `engine.js` on the page, and in the render workers through `desktop/ui/worker.js`, which shadows the
  web `worker.js` and does `importScripts('web/worker.js', 'engine-desk.js')`; it also answers `{type:'upright'}`).
  New params live in `params.desk` (`M.desk(p)` reads with defaults, `M.withDesk(p, part, value)` writes and drops
  default parts) so recipes stay compatible with the Android/web app. `M.fromJson`, `M.withGeometryOf`,
  `M.pasteFrom`, `M.cropBase` are wrapped there (perspective travels with the crop, not with recipes).
  `E.applyGeometry` is wrapped: 90° turns/flip → perspective warp → straighten + crop. Never change gh-pages files.
- AI (offline): `scripts/fetch-ai.js` (build step) copies onnxruntime-web 1.20.1's wasm build (`ort.wasm.min.js`,
  `ort-wasm-simd-threaded.{wasm,mjs}`) into `desktop/ai/` and downloads `u2netp.onnx` (subject, rembg release) and
  `face-rfb320.onnx` (Ultra-Light face detector); writes `ai/manifest.json`. `scripts/ai-smoke.js` runs both in
  Node; the step "Check the app itself" starts Electron with `LUMORA_SMOKE=1` (see `smokeTest()` in main.js) and
  runs the AI inside the real app — look for `[smoke] PASSED` in the Windows/Mac job logs. The page talks to
  `ui/ai-worker.js` (`aiRun()` in desk-pro.js). Sky has no model: `FDE.skyMask()` (colour + smoothness, grown from
  the top edge, minus the subject). AI masks are stored as small 8-bit bitmaps (base64, ≤192 px) in the edits.

## 3. How to work in a scheduled run

1. `add_repo` julian-ymo/Film-Desk with **push** access, clone, `git checkout desktop-app`. Read this file.
2. Get the engine locally for testing (the clone may already exist in the working directory; then just fetch and check out): `git fetch --depth 1 origin gh-pages && mkdir -p desktop/web && git --work-tree=desktop/web checkout FETCH_HEAD -- . && git reset -q` (desktop/web is git-ignored).
3. Build the next unchecked items (in order). Small, working steps; commit after each.
4. **Test** the UI in headless Chrome (Playwright for Python is installed, Chrome at /usr/bin/google-chrome):
   serve `desktop/` with a tiny static server that maps paths like `main.js` does, stub `window.lumoraDesktop`
   (fake sources, a few sample JPEGs generated with PIL), load the page, click through, check the console has no
   errors, screenshot each module. Fix what breaks before pushing.
5. Push (`git -c push.negotiate=true push`). The workflow builds Windows + Mac and refreshes the
   **desktop-preview** pre-release. Check it with `gh api repos/julian-ymo/Film-Desk/actions/runs?branch=desktop-app`
   (REST only; GraphQL is blocked). If the Mac job is *cancelled* (GitHub capacity), re-run:
   `gh api -X POST repos/julian-ymo/Film-Desk/actions/runs/<id>/rerun-failed-jobs`.
6. Tick the boxes below, update "Progress log", commit + push.
7. (v1, done — see BUILD_PLAN_V2.md instead) If everything is ticked: send the owner a push notification "Lumora Film desktop is 100% built" with
   https://github.com/julian-ymo/Film-Desk/releases/tag/desktop-preview and the list of what's included, then
   disable the repeating scheduled task "Lumora desktop build" (list_triggers → update/delete).
   Otherwise end with a short summary (what was built, what's next).

Commit messages end with the attribution lines required by the session. Never push to `main`. Never edit gh-pages.

---

## 4. Checklist

### Stage 1 — shell + Import & Library
- [x] main.js: serve `ui/` before the web build, `/web/` prefix, card/USB/folder listing, scan, RAW previews, copy originals, eject, save exports, show in folder
- [x] preload.js bridge
- [x] `ui/desk.css` (all styles), `ui/index.desk.html` (script order)
- [x] `desk-base.js`: inject web CSS, state `D`, header/nav, `render()`, sliders, sections, segmented/pills/switch/tick helpers, preview/before-after, filmstrip, the required globals
- [x] `desk-import.js`: sources (poll every 4 s), source grid with lazy thumbnails, select/sort/filter, imported detection, import options, import run with progress, eject
- [x] Library view: grid, selection, copy/paste parts, reset/remove with Undo, apply recipe, quick export, keyboard shortcuts
- [x] `desk-main.js`: boot (W.init, loadRecipes, loadExport, loadStudio, file input, drag & drop, paste, shortcuts), module switching
- [x] Rename `index.desk.html` → `index.html` once Import + Library work; test; push

### Stage 2 — Q Menu
- [x] Editor frame (`desk-editor.js`): preview, before/after, caption, undo/redo, filmstrip, opening photos
- [x] Left: Film Simulation list with live thumbnails + Strength; My Recipes (apply, save, delete)
- [x] Right: all sections incl. the app-style White Balance box, locks, resets, Save as recipe

### Stage 3 — Pro Edit (existing engine)
- [x] Histogram + EXIF
- [x] Crop & Straighten with on-photo crop frame
- [x] Light, Color, Color Mixer (HSL), Tone Curve (reuse), Effects (Glow etc.), Detail
- [x] Section resets, ↺, double-click reset; placeholders "coming in a later update" for not-yet-built sections

### Stage 4 — Export
- [x] All cards above, presets, targets, naming, folder saving via `saveFile`, film border, watermark, progress, Show in folder
- [x] Library "Export selected" uses the same pipeline

### Stage 5 — engine additions
- [x] Perspective (Upright Off/Auto/Level/Vertical/Full + sliders + grid) in preview and export
- [x] Color Grading wheels + Blending (+ Balance)
- [x] Texture
- [x] Masks: Brush, Linear, Radial, Color Range, Luminance Range, per-mask adjustments, invert/hide/delete/overlay

### Stage 6 — AI (offline)
- [x] onnxruntime-web + models bundled by the workflow; loader with progress; fallback message if a model fails
- [x] Select Subject / Sky / Background masks
- [x] Subject Perspective (Subject / Face / Brush; Turn, Tilt, Lean, Width, Height, Edge softness, Protect background)
- [x] Perspective "Upright: Subject"

### Finish
- [x] Full click-through test of every module; README in `desktop/` updated; version 1.3.0 everywhere
- [x] Notify the owner (push notification) and disable the repeating task

## 5. Progress log
- 2026-12-01: Phase 1 (web editor in a window) built and published as `desktop-preview` (Windows ok; Mac job was
  cancelled by GitHub capacity and re-run). Stage 1 shell work done; new UI files started (not active yet).
- 2026-12-01 (evening run): Built the whole new interface and **switched the app to it** (old editor: View › Classic
  Editor). Import (cards/USB/folders polled every 4 s, source grid with RAW previews, Select all, sort, RAW/JPG filter,
  IMPORTED marks, Copy to library / Use in place, recipe while importing, skip duplicates, RAW+JPG pairs, eject),
  Library (click/Shift/Ctrl select, Ctrl+A/C/V/R, Delete, Enter, copy/paste with parts, reset/remove with Undo,
  apply recipe, quick export), Q Menu (20 films with live thumbnails, My Recipes, all camera sections, app-style
  White Balance box with shift grid), Pro Edit (histogram + EXIF, Crop & Straighten with on-photo frame, Light with
  Auto, Color, Color Mixer, Tone Curve, Effects, Detail; Perspective/Subject/Masking/Color Grading/Texture say
  "coming soon"), Export (all cards, presets, naming, dated subfolder, film border with settings caption, progress +
  Stop, Show in folder). Choices made: (1) "Copy to library" also copies the originals to
  Pictures/Lumora Film/Originals/<date>; the Library always keeps its own copy, as the web app does. (2) Photos
  already imported are recognised by file name + size. (3) Pro "Auto level" is a plain "Level" (back to 0°) until a
  later stage adds horizon detection. (4) The film border frames the chosen export size, so the file is slightly
  larger than that size. (5) Edit › Copy/Paste/Select All act on photos (copy/paste edits) unless a text box is
  focused; a picture on the clipboard is imported instead. Undo/Redo stay keyboard-only (not in the menu).
  Next: Stage 5 engine additions, starting with Perspective. Owner to test: import from an SD card, the Q Menu
  White Balance box, Pro crop, Export to a folder.
- 2026-12-01 (same run, later): Stage 5 done. Perspective (Upright Auto/Level/Vertical/Full from straight-line
  detection in the worker, manual Vertical/Horizontal/Rotate/Aspect/Scale/Offset, Constrain crop, Grid), Color
  Grading (3 wheels + Blending + Balance), Texture, Masks (Brush, Linear, Radial, Color Range, Luminance Range, 7
  local adjustments each, invert/hide/delete, red overlay, handles on the photo). All saved in `params.desk`, applied
  in preview, Library thumbnails and export. Choices: Constrain crop is off by default (as in Lightroom; grey edges
  show until you crop or tick it); masks are placed relative to the finished (cropped) picture, so changing the crop
  later moves them with the frame; a new Linear mask starts at −1 EV and a new Radial at +0.8 EV so you can see it.
  Next: Stage 6 (offline AI). Plan for it: bundle onnxruntime-web (npm, copied into `desktop/ai/` by the workflow,
  served by main.js at `/ai/…`) + U²-Netp (`u2netp.onnx`, ~4.7 MB, rembg release) for Select Subject / Background;
  Sky as a colour/position heuristic (no model, keeps the app small) refined with the subject mask; add a CI smoke
  test (node + onnxruntime-web on a sample image) because the workspace cannot download packages or models.
- 2026-12-01 (same run, end): Stage 6 + Finish done — **every box is ticked**. Offline AI: Select Subject / Sky /
  Background masks, Subject Perspective (Subject AI / Face AI / Brush; Turn, Tilt, Lean, Width, Height, Edge
  softness, Protect background; small mesh-free warp, nothing invented behind the subject), Upright › Subject (line
  detection limited to the AI subject). The build fetches the runtime + models (~6 MB) and checks them; the real
  app passed its AI self-test on Windows (`[smoke] PASSED`, subject found). README rewritten. Full click-through of
  all modules passed in headless Chrome. Left for the owner to decide: remove View › Classic Editor once happy
  (one menu item in main.js). Ideas for later (not in the spec): sharper AI mask edges (edge-aware upscaling),
  masks that follow later crop changes, recipe import/share text as in the web app.
- 2026-12-01 21:50 UTC: Owner notified ("Lumora Film desktop is 100% built"). The scheduled task "Lumora desktop
  build" could NOT turn itself off (changing a scheduled task needs the owner's approval in a live chat) — the owner
  was asked to turn it off. **Later runs: everything is done and the owner already knows. Do not build, change or
  notify again; check that the latest desktop build succeeded (re-run a cancelled Mac job if needed) and end quietly.**
- 2026-12-03: Import speed fix — small cached thumbnails (thumbs.js: RAW preview read by range, proper JPEG end so Sony/Nikon/Canon previews aren't cut, EXIF orientation, OS thumbnails, disk cache), grid images kept across re-renders, drive polling async with timeouts, scan stats in parallel and keeps ids, originals copied per photo with progress.
