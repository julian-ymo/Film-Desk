# Lumora Film for Windows and Mac (1.3.0)

A desktop photo editor with the Lumora film engine (the same engine as the web and Android apps).
Four modules in the top bar, like Lightroom: **Import · Q Menu · Pro Edit · Export**.

## What's inside

- **Import & Library** — memory cards and USB drives appear by themselves (with Eject), plus Pictures, Downloads,
  Desktop and any folder. Grid of the card's photos (RAW shows its built-in preview), tick boxes, Select all,
  Newest/Oldest, All / RAW only / JPG only, photos already imported shown as IMPORTED. Options: Copy to library or
  Use in place, apply a recipe while importing, skip duplicates, RAW + JPG pairs → RAW only, eject when done.
  The Library: click / Shift-click / Ctrl-click to select, Ctrl+A, **Copy edits** (Ctrl+C) and **Paste edits**
  (Ctrl+V) with ticks for which parts, **Reset** (Ctrl+R) and Remove with Undo, apply a recipe, quick export.
- **Q Menu** — all 20 film simulations with live thumbnails of your photo, My Recipes (apply, save, delete), and
  the camera settings: Exposure & Tone (DR, D-Range Priority, Highlight, Shadow), the app's **White Balance box**
  (presets, Kelvin, B/Y/C/R shift grid), Color, Color Chrome, Grain, Detail, Monochrome, Smooth Skin.
- **Pro Edit** — histogram + camera info, Crop & Straighten (frame on the photo), Perspective with **Upright**
  (Auto, Level, Vertical, Full, Subject), Subject Perspective (turn / tilt / lean a person with AI or a brush),
  Masking (Brush, Linear, Radial, Colour Range, Luminance Range, and AI Subject / Sky / Background), Light, Color,
  Color Mixer, Tone Curve, Color Grading wheels, Effects (Glow, Halation, Mist, Vignette, Grain, Fade), Detail
  (with Texture). Every section has Reset; every slider has ↺ and double-click to reset. Before/After with `\`.
- **Export** — presets (JPG Full, JPG Small, Instagram, PNG Full), folder (Pictures › Lumora Film by default),
  dated subfolder, if-file-exists, file naming with a live example, JPEG / PNG / WebP, quality, file-size limit,
  sizing (never enlarges), output sharpening, metadata, watermark, **film border** with the settings printed on it,
  and Show in folder. Files go straight into the folder (no ZIP). Colour space: sRGB.
- **Offline AI** — subject, face and sky selection run on your computer (onnxruntime-web, WebAssembly, small
  models: U²-Netp and an ultra-light face detector, about 6 MB together). Nothing is uploaded.
- **App** — Open with › Lumora Film, drag and drop, paste a picture, File › Open Photos (Ctrl/Cmd+O), Open Exports
  Folder, automatic updates on Windows (Mac shows a Download button). View › Classic Editor opens the previous
  editor (same Library) while the new one settles in.

New desktop settings (perspective, grading, texture, masks, subject perspective) are stored in a separate
`desk` part of each photo's edits, so recipes stay readable by the Android and web apps.

## Build (no install needed)

GitHub builds it: **Actions › Build Desktop (Windows + Mac)**, on every push that changes `desktop/`, or press
**Run workflow**. Each build on the `desktop-app` branch refreshes the
[desktop-preview](https://github.com/julian-ymo/Film-Desk/releases/tag/desktop-preview) pre-release:

- `LumoraFilm-Setup.exe` — Windows
- `LumoraFilm-Mac-arm64.dmg` (Apple Silicon) and `LumoraFilm-Mac-x64.dmg` (Intel)

The build also downloads the offline AI (into `desktop/ai/`), checks it in Node, and opens the app hidden once to
run the AI inside it (`LUMORA_SMOKE=1`); these checks show in the log and never block the installer.

To publish, run the workflow by hand and type the release tag that holds the APK. The installers are attached to
that release, so `releases/latest/download/LumoraFilm-Setup.exe` works next to `LumoraFilm.apk`.

## First launch (no paid certificates)

- **Windows:** "Windows protected your PC" → **More info › Run anyway**.
- **Mac:** open once, then **System Settings › Privacy & Security › Open Anyway**.

## Run locally

```
cd desktop
git clone --depth 1 -b gh-pages https://github.com/julian-ymo/Film-Desk web
npm install
node scripts/fetch-ai.js     # optional: the offline AI
npm start
```

Code map and working notes: [BUILD_PLAN.md](BUILD_PLAN.md). Version: `"version"` in `package.json` (1.3.0).
