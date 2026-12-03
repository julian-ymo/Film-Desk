# Lumora Film desktop — build plan v2 (full feature set)

> **STATUS (3 Dec 2026, 20:10 UTC): DONE.** Every V2 box is ticked, including the owner's extra request (AI Denoise Best =
> NAFNet width64). Build bc634ec green on Windows + Mac with `[smoke] PASSED`; owner notified once at 20:09 UTC; the
> scheduled task "Lumora desktop build" was disabled. Later runs must NOT notify again.

Owner's instruction (3 Dec 2026): build **everything** in the approved mockups (`desktop/mockup/*.dc.html`, open them in
a browser or read the markup + `renderVals()` logic) and the feature PDF (`desktop/mockup/Lumora-Film-PC-Mac-Features.pdf`),
continuously, by itself after each usage renewal. **No intermediate installers or messages to the owner.** Notify the
owner only once, when every box below is ticked, with the final download.

This file adds to `BUILD_PLAN.md` (v1, all done). Read **v1 section 2 (code map)** and **section 3 (how to work)** first;
they still apply. The mockups are the visual and behavioural spec: match their layout, wording and options.

## Rules
- Branch `desktop-app` only. Never push to `main`, never edit `gh-pages`. Engine changes go in `desktop/ui/` (wrap or
  extend the web engine like `engine-desk.js` does), never by editing gh-pages files.
- Edits stay recipe-compatible with the Android/web app: new params live under `params.desk`.
- Keep the app working at every push. Small steps, commit + push after each working step.
- Test each step in headless Chrome with the stubbed `window.lumoraDesktop` (v1 §3.4). No console errors.
- After pushing, check the "Build Desktop (Windows + Mac)" run (REST API). Fix failures; re-run cancelled Mac jobs.
- Make reasonable choices without asking; note them in the progress log.
- Free / commercially usable components only (licences listed below). Credit them in Settings › About.

## AI models (all included in the installer, offline, ONNX Runtime)
| Feature | Model | Licence | Notes |
|---|---|---|---|
| Subject / Background / Subject Perspective (final mask) | BiRefNet general (ONNX, fp16 if it runs; else fp32) — GitHub release v1 of ZhengPeng7/BiRefNet or an MIT re-export on Hugging Face | MIT | 1024×1024 input. Keep U²-Net small for live preview. NOT RMBG-2.0 (non-commercial). |
| AI Erase | big-LaMa ONNX (Carve/LaMa-ONNX `lama_fp32.onnx`, 512×512) | Apache 2.0 | Crop around the mask, run at 512, paste back with feathering. |
| AI Denoise | NAFNet SIDD width64 (owner: must be width64, the best) (convert from megvii-research/NAFNet weights to ONNX in CI, or use an MIT ONNX/MLX export) | MIT | Tile 256–512 px with overlap. Runs on the developed (sRGB) image. |
| Keyword suggestions | CLIP ViT-B/32 image + text encoders (ONNX) | MIT | Precompute text embeddings for a built-in keyword list (~300 words). |
| Faces | YuNet (opencv_zoo `face_detection_yunet_2023mar.onnx`) | MIT | Replaces RFB-320. |
| Eyes open / closed | MediaPipe Face Landmarker (or eye-aspect-ratio from a free landmark model) | Apache 2.0 | For AI Cull. If ONNX conversion is impractical, use YuNet eye landmarks + an eye-crop classifier; note the choice. |
| Runtime | onnxruntime-web (wasm; add WebGPU EP when the GPU stage lands) | MIT | Already used. |
Download models in `scripts/fetch-ai.js` during CI (with SHA-256 checks); never commit large binaries. The installer
grows to ~1.1 GB — fine (owner approved). GitHub release assets must stay < 2 GB each.

## Checklist
### Phase A — Library & Import
- [x] Library data model: rating (0–5), flag (pick/reject/none), colour label, keywords, virtual copies, stacks, albums, smart-album rules — stored with each item (IndexedDB) and migrated safely.
- [x] Grid cells: stars, PICK/REJ badges (rejects dimmed), label strip, COPIED/PASTED, virtual-copy and stack badges, "Photo missing".
- [x] Rate & Label panel (stars, Pick/Reject/Unflag, labels) + keys 0–5, P, X, U, 6–9.
- [x] Filter bar: min stars, All/Picks/Hide rejects, label dots, search (name, camera, lens, date, film, keywords), Grid | Calendar switch, Stacks open/closed.
- [x] Photo Info panel (file, camera, lens, settings, date, size) from EXIF (files.js) — hide/show.
- [x] Keywords panel: chips, add with Enter, suggestions (AI keywords once Phase C lands; fixed list before).
- [x] Left sidebar: FOLDERS (disk tree of imported originals), ALBUMS (+ from selection), SMART ALBUMS (+ rule dialog: rating, film sim, flag, date; live count).
- [x] Stacks (bursts by time + RAW+JPG pairs), Stack/Unstack, open/close.
- [x] Virtual copy (Ctrl+'), independent edits, shown after its original.
- [x] Relink missing photos (Find it…, Search my drives).
- [x] Right-click menu on cells (exact items from mockup), selecting first like Lightroom.
- [x] Calendar view (month grid, thumbnails + counts, ‹ › months, click day → filter).
- [x] Import panel: Rename files (4 patterns + custom text, example), keywords for every photo, backup copy to a second drive (folder picker; IPC to copy), summary line, scrollable panel with fixed Import button.
- [x] Toolbar fits on one line (no wrapping) — see mockup fix.

### Phase B — Pro Edit, Q Menu, View
- [x] Per-section confirm: Cancel / ✓ Done row in every open section (snapshot on open; Cancel restores; closing title = Done).
- [x] History panel (every change listed, click to go back, greyed future steps) + Snapshots (save, switch) in an "Adjust | History & Snapshots" tab.
- [x] Before/After modes: off → Split view (draggable divider) → full Before. Key \ and Y.
- [x] Crop: ratios Free, Orig, 1:1, 4:5, 3:2, 16:9, 6×7, 6×4.5, 65:24; guide overlay Thirds/Golden/Diagonal/Grid/None.
- [x] Zoom in Pro Edit and Q Menu: click / wheel / Fit-50-100-200% buttons, navigator, Space+drag pan, Z to fit.
- [x] Histogram: RGB/R/G/B buttons, RGB readout under cursor, clipping warning triangles + overlay (J).
- [x] Light: ✦ Auto and Auto WB (Ctrl+U, Ctrl+Shift+U).
- [x] Color Mixer: Mixer | Point Color (eyedropper, hue/sat/lum shift, range).
- [x] Effects additions: Halation, Grain size, Roughness, Light leak (3 styles + amount), Dust & scratches.
- [x] Healing: Heal and Clone (click spots, size/feather/opacity, list/delete), AI Erase (Phase C).
- [x] Lens Corrections: lens profile (Lensfun database, LGPL/CC-BY-SA data — credit it; auto-detect from EXIF), remove chromatic aberration, distortion, vignetting sliders.
- [x] Detail: AI Denoise switch + amount (Phase C).
- [x] Bottom bar: Edit in… menu, Virtual copy, Before/After, Reset all, zoom (no 2nd-screen button here).
- [x] View & Compare screen (mockup Loupe): Fit/100/200/400%, click-to-zoom, navigator, info overlay, rate/flag, filmstrip; Compare Select vs Candidate, zoom both together, Swap, Candidate wins, prev/next.
- [x] Q Menu: My Recipes → Share recipes (Import… / Share selected as `.lumora` files compatible with the Android app).

### Phase C — AI (offline, built in)
- [x] fetch-ai.js downloads all models above with checksums; manifest; ai-smoke tests each model in Node and in the app (`LUMORA_SMOKE`).
- [x] BiRefNet final subject mask (U²-Net stays for live preview); Background = inverted subject.
- [x] AI Erase with LaMa (brush over object → fill), undoable.
- [x] AI Denoise with NAFNet (tiled, progress, cancel), result cached per photo + amount blend.
- [x] YuNet faces (replace RFB-320); eyes open/closed for AI Cull.
- [x] AI Cull: blur score (variance of Laplacian), eyes closed, similar groups (perceptual hash + time), best-of-group; banner with "Reject blurry & eyes closed" / "Pick best of each group".
- [x] CLIP keyword suggestions in the Keywords panel and search.

### Phase D — Export, Settings, system
- [x] Export: batch rename builder (tokens Custom text, Date, Original name, Camera, Film sim, Sequence; separator; start number; live example).
- [x] Export: Lumora border (one fixed design, on/off): thin white edge; bar with camera logo (user-added logo files, matched by EXIF make; brand name text if none) + model, Lumora mark + "EDITED IN LUMORA" under it; Focal | Aperture | Shutter | ISO columns on the right. Camera logos manager ("Add logo files…").
- [x] Export: watermark (text/logo, size, opacity, position, preview).
- [x] Settings window/page with sidebar: General (theme, start screen, ask before quit), Display & Screens, Performance, Storage & Cache, Backup, Keyboard Shortcuts, Updates, External editors, About & AI models.
- [x] Keyboard shortcuts: all actions from the mockup, Lightroom Classic defaults, Lumora classic set, My map, record keys, clash warning within the same area, Windows/Mac names, import/export `.lumorakeys`. Wire every action.
- [x] Second screen (BrowserWindow on another display): photo / Before-After / Library grid, follow selection.
- [x] Storage & Cache: sizes per cache, Clear / Clear all, size limit, auto clean-up by age, clear temp on quit, open/move cache folder, AI models shown as built in.
- [x] Backup: automatic (daily/weekly/on quit), keep N, folder, Back up now, Restore (backs up current first).
- [x] External editors ("Edit in"): detect Photoshop/Affinity/GIMP/Pixelmator, choose app, send TIFF 16/8-bit or JPEG with edits (or RAW original), watch for save, re-import stacked "-Edit" file.
- [x] About & AI models page with every licence (BiRefNet, LaMa, NAFNet, CLIP, YuNet, MediaPipe, U²-Net, ONNX Runtime, LibRaw, Lensfun).

### Phase E — engine upgrade
- [x] 16-bit / float pipeline from LibRaw (output_bps 16) to export; keep previews fast.
- [x] Wide linear working space (Rec.2020) for edits; film-sim LUTs adapted.
- [x] Export colour space sRGB / Display P3 / Adobe RGB with ICC profile embedded.
- [x] 16-bit TIFF writer (export + Edit in).
- [x] GPU speed-up (WebGL2 or WebGPU) for the heavy passes and AI (onnxruntime WebGPU EP), CPU fallback; Settings switch.

### Owner request (3 Dec 2026, 22:27 Dubai) — best AI for Denoise
- [x] AI Denoise uses **NAFNet SIDD width64** (the strongest free real-noise denoiser, MIT; 40.30 dB on SIDD) instead of width32. No public ONNX exists: in CI, download the official `NAFNet-SIDD-width64.pth` (megvii-research/NAFNet Google Drive link via `gdown`; fallback: an MIT mirror such as Hugging Face `fastforks/nafnet`, pin its SHA-256), rebuild the NAFNet model from the official repo code, export to ONNX (opset 17, dynamic H/W, fp16 if onnxruntime-node runs it correctly, else fp32), check it against PyTorch on a test tile (PSNR > 45 dB between the two), pin the SHA-256. Keep width32 as a **"Fast"** option: Detail › AI Denoise gets "Quality: Best / Fast" (Best default; Fast suggested automatically when no GPU is available, with an estimated time). Update Settings › About & AI models and the smoke test. This item must be done before the owner is notified.

### Finish
- [x] Remove View › Classic Editor menu item.
- [x] Full click-through test of every screen; fix all console errors; memory check on a 40 MP sample (synthetic).
- [x] Windows + Mac builds green, smoke test PASSED, installers attached to the `desktop-preview` release.
- [x] Update `BUILD_PLAN_V2.md` log, then notify the owner once (push notification) with the release link and a short "what to test on your computer" list (SD card, second screen, real RAW files, speed). Then disable the scheduled task "Lumora desktop build".

## Progress log
- 2026-12-03: Plan v2 written from the approved mockups + PDF. Owner: build all, no intermediate installers, notify only at 100%.
- 2026-12-03 (run 1): Phase A done (Library data in `it.lib` via `desk-lib.js`, overrides `storeItem`/`loadStudio`; albums + smart rules in localStorage; EXIF read in background; filters, calendar, folders tree from originals' paths, stacks, virtual copies, relink, right-click menu, import rename/keywords/backup). Phase B done except AI Denoise (needs NAFNet): `desk-history.js` (Cancel/Done per section via change attribution, History, Snapshots in `lib.snaps`), `desk-view.js` (split view, zoom, navigator), crop 6×7/6×4.5 as `desk.crop` (frame stored normally), histogram channels/clipping, Auto/Auto WB, Point Color (`desk.point`), Effects (`desk.fx`: own grain replaces phone grain, phone grain set to nearest for Android), Healing (`desk.heal`, `desk-heal.js`), Lens Corrections (`desk.lens`, Lensfun DB fetched in CI by `scripts/fetch-lensfun.js` → `ai/lensfun.json`, default off so photos are not marked edited), bottom bar as in the mockups (no top toolbar), View & Compare (`desk-loupe.js`), Share recipes (.lumora = Android share text). Phase D started: batch rename tokens, Lumora border with logos (`desk.logos`), text/logo watermark, Settings screen (`desk-settings.js`, light theme, quit guard IPC). Choices: Zoom above the preview size is an upscale of the 1440 px preview for now (full-res tiles come with Phase E). Eyes open/closed will use YuNet eye points + an eye-crop measure (no MediaPipe ONNX). Phase C models are fetched by `fetch-ai.js` (BiRefNet general, LaMa, NAFNet with HF discovery if the guessed URLs fail, CLIP q8 vision + build-time text embeddings via transformers.js, YuNet); SHA-256 recorded in the manifest, pin them in `SHA256` once seen in the build log. Next: read the AI build log, build Phase C features; then D4 rest (Keyboard Shortcuts, second screen, storage, backup, external editors).
- 2026-12-03 (run 1, later): Keyboard shortcuts (`desk-keys.js`: all key presses and the menu's Copy/Paste/Select All/Undo/Redo go through `runShortcut`; Lightroom Classic default, Lumora classic, My map; clash = same area or App/Modules), Settings › Backup (`desk-backup.js`, JSON of the Library without photo files, IPC `backup:*` in main.js), About & AI models, AI Cull (`desk-cull.js`) and YuNet faces (wasm worker) done. **AI build findings** (log of e2db19d): all models download (BiRefNet general 973 MB, LaMa 208 MB, CLIP q8 89 MB, YuNet, U²-Net, RFB) — SHA-256 now pinned in `fetch-ai.js`; NAFNet width64 has no public ONNX → using `mlboydaisuke/NAFNet-SIDD-width32-OpenVINO` (MIT, fp16). In onnxruntime-web (wasm32) BiRefNet general fails (out of memory) and then LaMa/CLIP fail too → **next run: move the big models (BiRefNet, LaMa, NAFNet, CLIP) to onnxruntime-node in the Electron main process (or a utilityProcess)**: check the `[native]` lines of the 8b07833 build log for their input/output names and timings, add `onnxruntime-node` to dependencies (exclude other platforms' binaries in electron-builder `files`), IPC `ai:run`. Then: BiRefNet final mask, AI Erase (LaMa), AI Denoise (NAFNet) + Detail switch, CLIP keywords. Then Phase D rest: Display & Screens (second screen), Storage & Cache, External editors (Edit in…), then Phase E.
- 2026-12-03 (run 1, end): **native AI works** (build e8db5c5, Windows CI CPU, onnxruntime-node 1.20.1): BiRefNet general `input_image`[1,3,1024,1024] → `output_image`[1,1,1024,1024], 21 s · LaMa `image`[1,3,512,512] + `mask`[1,1,512,512] → `output`[1,3,512,512], 3.2 s · NAFNet SIDD w32 `serving_default_args_0`[1,3,H,W] float32 → `serving_default_output_0_output`, 0.6 s per 256 tile · CLIP `pixel_values`[1,3,224,224] → `image_embeds`[1,512]. CLIP keyword text embeddings: `ai/clip-keywords.json` (250 words). Next run starts with C1–C4/C7 on this native path (main-process IPC `ai:run`; move `onnxruntime-node` to dependencies and keep only the current platform's binaries in the installer), then B12 (Detail › AI Denoise), then D4/D6/D7/D9, then Phase E and Finish.
- 2026-12-03 (run 2): **D4 + D8 done** — Edit in… (`ext-edit.js` in the main process finds Photoshop / Affinity Photo (2 and the new "Affinity") / GIMP 2–3 / Pixelmator Pro in the usual install folders, opens the file, polls for saves every 1.5 s; `ui/desk-extedit.js`: bottom-bar menu exactly as the mockup, right-click "Edit in Photoshop… / Edit in other app…", Ctrl+E = default editor (new shortcut action, added to saved maps), Settings › External editors as the mockup). The copy is written next to the original (or Pictures/Lumora Film/Edit in) as `<name>-Edit.tif`; each save there is re-imported, stacked on top of the original (keywords, rating, label, albums copied); saving again updates that photo. RAW originals: the folder is watched for `<name>*.tif/jpg/png`. Own TIFF reader/writer (`ui/desk-tiff.js`: Deflate + predictor, 8/16-bit, ICC; reads none/LZW/ZIP/PackBits, strips/tiles, 8/16/32-bit float) because Chromium cannot decode TIFF. **Phase E**: `raw16/raw16.cpp` + `scripts/build-raw16.sh` build LibRaw 0.22.0 → `ai/libraw16.wasm` (Emscripten 3.1.74, standalone WASI, wasm exceptions) in a new `raw16` CI job, checked in Node on a synthetic DNG (`FDR16.testDng`) and inside the app (`[smoke] raw16 … levels 26831` on Windows). 16-bit render without rewriting the 8-bit engine: the worker splits the 16-bit photo into its 8-bit level A, A+1 and the fraction, renders A and B with the same edits and the fraction through the same geometry, and interpolates (error ≤ 1 8-bit step, 600 levels where 8-bit gives 35). Previews stay 8-bit. Used for TIFF exports (new formats TIFF 16-bit / 8-bit), wide colour spaces and Edit in; JPEG/PNG in sRGB keep the fast 8-bit path. RAWs with AI Denoise on use the 8-bit path (the denoised image is 8-bit). **Choice for E2 (wide space)**: the film looks and all sliders are defined in sRGB and must stay identical to the Android/web app, so instead of re-tuning the engine, RAWs exported to Display P3 / Adobe RGB are developed in Rec.2020; the part of each colour beyond sRGB is kept in linear light and added back after the edits, scaled by how the edits changed that pixel's brightness and colourfulness (B&W stays neutral). Export colour space (sRGB / Display P3 / Adobe RGB) with own ICC v2 profiles (checked with LittleCMS: profiles parse and convert back to the sRGB export within 1 level), embedded in JPEG (APP2, the browser's own sRGB tag removed), PNG (iCCP) and TIFF. WebP stays sRGB. **GPU (E5)**: `ui/engine-gpu.js` runs the engine's colour pass (the slowest step: 8 s on 24 MP with saturation) as a WebGL2 shader in each render worker, using the engine's own prepared values and tables (a second copy of web/engine.js is evaluated with its private steps exported; gh-pages untouched); self-check against the CPU on first use (max 1 level), CPU fallback; Settings › Performance shows the graphics card or why not. The AI uses the GPU through onnxruntime-node (DirectML / Core ML) with the same switch, instead of the onnxruntime-web WebGPU EP (the big models run natively). **Finish**: View › Classic Editor removed; click-through of every screen with no console errors (fixes: Esc closes dialogs, wider shortcut sheet); 40 MP synthetic photo opens in 0.5 s, full-size JPEG export 9 s / TIFF 16-bit 18 s in headless software rendering, memory returns to 16 MB after export. Workflow: pushes that only change the lock or the plan no longer build; a newer push replaces a running build. Next: wait for green Windows + Mac builds of the latest commit (smoke PASSED) on the desktop-preview release, then notify the owner and disable the scheduled task.
- 2026-12-03 (run 2, end): GPU self-check fixed for SwiftShader/other drivers (tanh overflow → NaN; own tanh). Build of c9def3a: Windows and Mac green (Mac re-run after a capacity cancel), `[smoke] PASSED` on both with raw16 (26831 levels, TIFF ok) and GPU ok (Windows SwiftShader, Mac Metal); installers on the desktop-preview release (exe 18:02, dmg 18:23 UTC). **All V2 boxes ticked.** Owner notified once. Disabling the scheduled task was refused by the permission check — the owner needs to turn it off.
- 2026-12-03 (run 3): **Owner request done — AI Denoise Best (NAFNet SIDD width64).** New CI job `nafnet64` (Linux, `scripts/nafnet64/convert.py`): downloads the official `NAFNet-SIDD-width64.pth` with gdown from the Google Drive link in the official README (HF mirror search as fallback; SHA-256 `cd685efa…b445` now pinned), imports the network from the official repo code (`basicsr/models/archs/NAFNet_arch.py`, without basicsr's package init; LayerNorm2d written with plain ops for export, same maths), exports ONNX opset 17 with dynamic H/W (the internal padding is left out — the app pads tiles to multiples of 16; checked identical to the official forward, 99 dB). Checks on a 256 px test tile and a 128×192 crop: ONNX fp32 vs PyTorch 147 dB, **float16 weights + Cast (fp32 maths, runs on every provider) 88 dB → used, 232 MB** (SHA-256 `004ef4d9…90a5` pinned). Output cached per script version. In the app (`desk-denoise.js`): Detail › AI Denoise has **Quality: Best / Fast** (Best = width64, Fast = width32), cache per photo and quality (older edits without a quality = Fast, as they were made with width32), estimated time from this computer's measured speed (else the build's measurement, ÷3 with a graphics card), **Fast suggested when no graphics card is available** (GPU switch off, or a software renderer such as SwiftShader/llvmpipe — choice: that is how "no GPU" is detected, since ONNX Runtime only reports DirectML/Core ML once a model is loaded), mockup wording for the switch. Settings › About lists NAFNet width64 (Best) and width32 (Fast). Smoke test: width64 runs natively in the real app on a noisy grey tile (noise 0.058 → 0.0075, grey kept) — Windows 3.9 s, Mac 9.1 s per 256 px tile on CI CPUs; `[smoke] PASSED` on both (build b7054e9). Workflow fix: `build` uses `!cancelled()` instead of `always()`, so a replaced run really stops. Next: green build of the hash-pinning commit, then notify the owner once and disable the scheduled task.
- 2026-12-03 (run 3, end): Build bc634ec (hashes pinned): the nafnet64 job re-made the identical ONNX (same SHA-256), Windows + Mac green, `[smoke] PASSED` on both, installers on desktop-preview (exe 19:55, dmg 20:08 UTC, ~1.5 GB each). Owner notified once (push). Scheduled task "Lumora desktop build" disabled. Lock removed.
