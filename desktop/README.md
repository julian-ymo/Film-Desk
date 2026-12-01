# Lumora Film for Windows and Mac

The desktop app is a window around the Lumora web editor, so desktop, web and Android share one film engine.
At build time the latest web version (the `gh-pages` branch) is copied into `desktop/web/`.

## Build (no install needed)

GitHub builds it: **Actions › Build Desktop (Windows + Mac)**. It runs on every push that changes `desktop/`,
or press **Run workflow**. Download the installers from the run's **Artifacts**:

- `LumoraFilm-Windows` → `LumoraFilm-Setup.exe`
- `LumoraFilm-macOS` → `LumoraFilm-Mac-arm64.dmg` (Apple Silicon) and `LumoraFilm-Mac-x64.dmg` (Intel)

To publish, run the workflow by hand and type the release tag that holds the APK. The installers are attached to
that release, so `releases/latest/download/LumoraFilm-Setup.exe` works next to `LumoraFilm.apk`.

## What the desktop shell adds

- Opens photos with **Open with › Lumora Film** (JPG, PNG, HEIC, TIFF and RAW), or by drag and drop.
- **File › Open Photos…** (Ctrl/Cmd+O) and **File › Open Exports Folder**.
- Exports save straight to **Pictures › Lumora Film**.
- Works offline. Recipes, Studio and settings stay when you update.
- **Updates:** Windows downloads new versions by itself and asks to restart. Mac shows a Download button
  (fully automatic updates on Mac need a paid Apple Developer ID).

## First launch (no paid certificates)

- **Windows:** "Windows protected your PC" → **More info › Run anyway**.
- **Mac:** open once, then **System Settings › Privacy & Security › Open Anyway**.

## Run locally

```
cd desktop
git clone --depth 1 -b gh-pages https://github.com/julian-ymo/Film-Desk web
npm install
npm start
```

Version: change `"version"` in `package.json` (now 1.3.0).
