# Lumora Film desktop — build plan v2 (full feature set)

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
| AI Denoise | NAFNet SIDD width64 (convert from megvii-research/NAFNet weights to ONNX in CI, or use an MIT ONNX/MLX export) | MIT | Tile 256–512 px with overlap. Runs on the developed (sRGB) image. |
| Keyword suggestions | CLIP ViT-B/32 image + text encoders (ONNX) | MIT | Precompute text embeddings for a built-in keyword list (~300 words). |
| Faces | YuNet (opencv_zoo `face_detection_yunet_2023mar.onnx`) | MIT | Replaces RFB-320. |
| Eyes open / closed | MediaPipe Face Landmarker (or eye-aspect-ratio from a free landmark model) | Apache 2.0 | For AI Cull. If ONNX conversion is impractical, use YuNet eye landmarks + an eye-crop classifier; note the choice. |
| Runtime | onnxruntime-web (wasm; add WebGPU EP when the GPU stage lands) | MIT | Already used. |
Download models in `scripts/fetch-ai.js` during CI (with SHA-256 checks); never commit large binaries. The installer
grows to ~1.1 GB — fine (owner approved). GitHub release assets must stay < 2 GB each.

## Checklist
### Phase A — Library & Import
- [ ] Library data model: rating (0–5), flag (pick/reject/none), colour label, keywords, virtual copies, stacks, albums, smart-album rules — stored with each item (IndexedDB) and migrated safely.
- [ ] Grid cells: stars, PICK/REJ badges (rejects dimmed), label strip, COPIED/PASTED, virtual-copy and stack badges, "Photo missing".
- [ ] Rate & Label panel (stars, Pick/Reject/Unflag, labels) + keys 0–5, P, X, U, 6–9.
- [ ] Filter bar: min stars, All/Picks/Hide rejects, label dots, search (name, camera, lens, date, film, keywords), Grid | Calendar switch, Stacks open/closed.
- [ ] Photo Info panel (file, camera, lens, settings, date, size) from EXIF (files.js) — hide/show.
- [ ] Keywords panel: chips, add with Enter, suggestions (AI keywords once Phase C lands; fixed list before).
- [ ] Left sidebar: FOLDERS (disk tree of imported originals), ALBUMS (+ from selection), SMART ALBUMS (+ rule dialog: rating, film sim, flag, date; live count).
- [ ] Stacks (bursts by time + RAW+JPG pairs), Stack/Unstack, open/close.
- [ ] Virtual copy (Ctrl+'), independent edits, shown after its original.
- [ ] Relink missing photos (Find it…, Search my drives).
- [ ] Right-click menu on cells (exact items from mockup), selecting first like Lightroom.
- [ ] Calendar view (month grid, thumbnails + counts, ‹ › months, click day → filter).
- [ ] Import panel: Rename files (4 patterns + custom text, example), keywords for every photo, backup copy to a second drive (folder picker; IPC to copy), summary line, scrollable panel with fixed Import button.
- [ ] Toolbar fits on one line (no wrapping) — see mockup fix.

### Phase B — Pro Edit, Q Menu, View
- [ ] Per-section confirm: Cancel / ✓ Done row in every open section (snapshot on open; Cancel restores; closing title = Done).
- [ ] History panel (every change listed, click to go back, greyed future steps) + Snapshots (save, switch) in an "Adjust | History & Snapshots" tab.
- [ ] Before/After modes: off → Split view (draggable divider) → full Before. Key \ and Y.
- [ ] Crop: ratios Free, Orig, 1:1, 4:5, 3:2, 16:9, 6×7, 6×4.5, 65:24; guide overlay Thirds/Golden/Diagonal/Grid/None.
- [ ] Zoom in Pro Edit and Q Menu: click / wheel / Fit-50-100-200% buttons, navigator, Space+drag pan, Z to fit.
- [ ] Histogram: RGB/R/G/B buttons, RGB readout under cursor, clipping warning triangles + overlay (J).
- [ ] Light: ✦ Auto and Auto WB (Ctrl+U, Ctrl+Shift+U).
- [ ] Color Mixer: Mixer | Point Color (eyedropper, hue/sat/lum shift, range).
- [ ] Effects additions: Halation, Grain size, Roughness, Light leak (3 styles + amount), Dust & scratches.
- [ ] Healing: Heal and Clone (click spots, size/feather/opacity, list/delete), AI Erase (Phase C).
- [ ] Lens Corrections: lens profile (Lensfun database, LGPL/CC-BY-SA data — credit it; auto-detect from EXIF), remove chromatic aberration, distortion, vignetting sliders.
- [ ] Detail: AI Denoise switch + amount (Phase C).
- [ ] Bottom bar: Edit in… menu, Virtual copy, Before/After, Reset all, zoom (no 2nd-screen button here).
- [ ] View & Compare screen (mockup Loupe): Fit/100/200/400%, click-to-zoom, navigator, info overlay, rate/flag, filmstrip; Compare Select vs Candidate, zoom both together, Swap, Candidate wins, prev/next.
- [ ] Q Menu: My Recipes → Share recipes (Import… / Share selected as `.lumora` files compatible with the Android app).

### Phase C — AI (offline, built in)
- [ ] fetch-ai.js downloads all models above with checksums; manifest; ai-smoke tests each model in Node and in the app (`LUMORA_SMOKE`).
- [ ] BiRefNet final subject mask (U²-Net stays for live preview); Background = inverted subject.
- [ ] AI Erase with LaMa (brush over object → fill), undoable.
- [ ] AI Denoise with NAFNet (tiled, progress, cancel), result cached per photo + amount blend.
- [ ] YuNet faces (replace RFB-320); eyes open/closed for AI Cull.
- [ ] AI Cull: blur score (variance of Laplacian), eyes closed, similar groups (perceptual hash + time), best-of-group; banner with "Reject blurry & eyes closed" / "Pick best of each group".
- [ ] CLIP keyword suggestions in the Keywords panel and search.

### Phase D — Export, Settings, system
- [ ] Export: batch rename builder (tokens Custom text, Date, Original name, Camera, Film sim, Sequence; separator; start number; live example).
- [ ] Export: Lumora border (one fixed design, on/off): thin white edge; bar with camera logo (user-added logo files, matched by EXIF make; brand name text if none) + model, Lumora mark + "EDITED IN LUMORA" under it; Focal | Aperture | Shutter | ISO columns on the right. Camera logos manager ("Add logo files…").
- [ ] Export: watermark (text/logo, size, opacity, position, preview).
- [ ] Settings window/page with sidebar: General (theme, start screen, ask before quit), Display & Screens, Performance, Storage & Cache, Backup, Keyboard Shortcuts, Updates, External editors, About & AI models.
- [ ] Keyboard shortcuts: all actions from the mockup, Lightroom Classic defaults, Lumora classic set, My map, record keys, clash warning within the same area, Windows/Mac names, import/export `.lumorakeys`. Wire every action.
- [ ] Second screen (BrowserWindow on another display): photo / Before-After / Library grid, follow selection.
- [ ] Storage & Cache: sizes per cache, Clear / Clear all, size limit, auto clean-up by age, clear temp on quit, open/move cache folder, AI models shown as built in.
- [ ] Backup: automatic (daily/weekly/on quit), keep N, folder, Back up now, Restore (backs up current first).
- [ ] External editors ("Edit in"): detect Photoshop/Affinity/GIMP/Pixelmator, choose app, send TIFF 16/8-bit or JPEG with edits (or RAW original), watch for save, re-import stacked "-Edit" file.
- [ ] About & AI models page with every licence (BiRefNet, LaMa, NAFNet, CLIP, YuNet, MediaPipe, U²-Net, ONNX Runtime, LibRaw, Lensfun).

### Phase E — engine upgrade
- [ ] 16-bit / float pipeline from LibRaw (output_bps 16) to export; keep previews fast.
- [ ] Wide linear working space (Rec.2020) for edits; film-sim LUTs adapted.
- [ ] Export colour space sRGB / Display P3 / Adobe RGB with ICC profile embedded.
- [ ] 16-bit TIFF writer (export + Edit in).
- [ ] GPU speed-up (WebGL2 or WebGPU) for the heavy passes and AI (onnxruntime WebGPU EP), CPU fallback; Settings switch.

### Finish
- [ ] Remove View › Classic Editor menu item.
- [ ] Full click-through test of every screen; fix all console errors; memory check on a 40 MP sample (synthetic).
- [ ] Windows + Mac builds green, smoke test PASSED, installers attached to the `desktop-preview` release.
- [ ] Update `BUILD_PLAN_V2.md` log, then notify the owner once (push notification) with the release link and a short "what to test on your computer" list (SD card, second screen, real RAW files, speed). Then disable the scheduled task "Lumora desktop build".

## Progress log
- 2026-12-03: Plan v2 written from the approved mockups + PDF. Owner: build all, no intermediate installers, notify only at 100%.
