/* Lumora Film desktop — Settings (Ctrl+,): General, Display & Screens, Performance, Storage & Cache, Backup,
   Keyboard Shortcuts, Updates, External editors, About & AI models. Settings live in localStorage (desk.settings). */
'use strict';

const SETTINGS_DEFAULTS = { theme: 'dark', start: 'library', quitAsk: true, gpu: true, mem: 'balanced', updates: true, beta: false,
  sec2: false, sec2Show: 'photo', sec2Screen: 0, follow: true,
  cacheLimit: 5, autoClear: true, clearAge: 30, quitClear: false,
  backup: true, backupFreq: 'day', backupKeep: 10, backupDir: '',
  extDefault: '', extFmt: 'tiff16', extCs: 'srgb', extStack: true, extRaw: false, extApps: [] };
D.set = Object.assign({}, SETTINGS_DEFAULTS, LS.get('desk.settings', {}));
function setSetting(o) { Object.assign(D.set, o); LS.set('desk.settings', D.set); applyTheme(); if (DESK && DESK.settingsChanged) DESK.settingsChanged(JSON.parse(JSON.stringify(D.set))); if (D.sec2On && ('sec2Show' in o || 'follow' in o)) sec2Push(true); if (D.sec2On && 'sec2Screen' in o) setSecondScreen(true); render(); }
D.settingsPage = null;   // null = closed, else a page id
D.settingsMsg = '';
const SETTINGS_PAGES = [['general', 'General'], ['display', 'Display & Screens'], ['perf', 'Performance'], ['storage', 'Storage & Cache'], ['backup', 'Backup'],
  ['keys', 'Keyboard Shortcuts'], ['updates', 'Updates'], ['editors', 'External editors'], ['about', 'About & AI models']];
D.settingsBuilders = {}; // page id → () => [rows] (other files add theirs)

function openSettings(page) { D.settingsPage = page || D.lastSettingsPage || 'general'; D.settingsMsg = ''; render(); }
function closeSettings() { D.lastSettingsPage = D.settingsPage; D.settingsPage = null; render(); }

// ------------------------------------------------------------------ theme
function applyTheme() {
  const t = D.set.theme === 'system' ? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') : D.set.theme;
  document.documentElement.dataset.theme = t;
}
matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyTheme);
applyTheme();

// ------------------------------------------------------------------ rows
const setRow = (title, sub, ctl) => h('div', { class: 'd-setrow' }, h('div', { class: 'd-grow', style: { minWidth: 0 } }, h('div', { class: 't' }, title), sub ? h('div', { class: 'd-note' }, sub) : null), ctl);
const setSeg = (title, sub, key, opts) => setRow(title, sub, seg(opts, D.set[key], v => setSetting({ [key]: v }), { label: title }));
const setTog = (title, sub, key, onChange) => setRow(title, sub, h('button', { class: 'd-switch bare' + (D.set[key] ? ' on' : ''), role: 'switch', 'aria-checked': String(!!D.set[key]), 'aria-label': title,
  onclick: () => { const v = !D.set[key]; setSetting({ [key]: v }); if (onChange) onChange(v); } }, h('span', { class: 't' })));
const setBtns = (title, sub, btns) => setRow(title, sub, h('div', { class: 'd-row', style: { gap: '6px' } }, btns.map(([t, fn, primary, disabled]) => h('button', { class: 'd-btn' + (primary ? ' amber' : ''), disabled: !!disabled, onclick: fn }, t))));
const sayS = m => { D.settingsMsg = m; render(); };

D.settingsBuilders.general = () => ['How Lumora looks and starts.', [
  setSeg('Theme', 'Dark is easiest on photos', 'theme', [['dark', 'Dark'], ['light', 'Light'], ['system', 'Same as system']]),
  setSeg('Open on start', 'What you see when Lumora opens', 'start', [['library', 'Library'], ['last', 'Last photo I edited']]),
  setTog('Ask before quitting during an export', 'So a long export is never cut off', 'quitAsk')]];
D.settingsBuilders.perf = () => ['Speed, memory and disk space.', [
  setTog('GPU speed-up', 'Uses the graphics card for the heavy steps and the AI when it can', 'gpu'),
  setSeg('Memory use', 'Lower it if other apps feel slow', 'mem', [['low', 'Low'], ['balanced', 'Balanced'], ['max', 'Max speed']]),
  setBtns('Caches and storage', 'Cache size and clearing are in Storage & Cache', [['Open Storage & Cache', () => openSettings('storage')]])]];
D.settingsBuilders.updates = () => ['Lumora checks online and updates itself.', [
  setTog('Check for updates automatically', 'You are on version ' + (D.version || '—'), 'updates'),
  setTog('Try preview versions', 'New features earlier, may have bugs', 'beta'),
  setBtns('Check now', '', [['Check for updates', async () => { if (!DESK) return; sayS('Checking…'); try { await DESK.checkForUpdates(); sayS('Done — if a new version was found, Lumora asks to install it.'); } catch (_) { sayS('Could not check for updates right now.'); } }, true]])]];

// ------------------------------------------------------------------ About & AI models (every licence)
let aiManifest = null;
function loadManifest() { if (aiManifest) return; aiManifest = {}; fetch('ai/manifest.json').then(r => r.ok ? r.json() : {}).then(j => { aiManifest = j || {}; if (D.settingsPage === 'about') render(); }).catch(() => {}); }
const CREDITS = [
  ['scene', 'UperNet ConvNeXt-small (ADE20K)', 'Select Sky, people for Select Subject and Subject Perspective', 'MIT', 'huggingface.co/openmmlab/upernet-convnext-small · exported to ONNX'],
  ['birefnet', 'BiRefNet', 'Select Subject / Background when there are no people', 'MIT', 'github.com/ZhengPeng7/BiRefNet'],
  ['lama', 'big-LaMa', 'AI Erase', 'Apache 2.0', 'github.com/advimman/lama · ONNX by Carve'],
  ['nafnet64', 'NAFNet SIDD width64', 'AI Denoise · Best', 'MIT', 'github.com/megvii-research/NAFNet · converted to ONNX from the official weights'],
  ['nafnet', 'NAFNet SIDD width32', 'AI Denoise · Fast', 'MIT', 'github.com/megvii-research/NAFNet · ONNX by mlboydaisuke'],
  ['clip', 'CLIP ViT-B/32', 'Keyword suggestions and search', 'MIT', 'github.com/openai/CLIP · ONNX by Xenova'],
  ['yunet', 'YuNet', 'Face detection, eyes for AI Cull', 'MIT', 'github.com/opencv/opencv_zoo'],
  ['subject', 'U²-Net small', 'Quick masks while you work', 'Apache 2.0', 'github.com/xuebinqin/U-2-Net'],
  ['face', 'Ultra-Light face detector', 'Face masks (fallback)', 'MIT', 'github.com/Linzaer/Ultra-Light-Fast-Generic-Face-Detector-1MB'],
  ['ort', 'ONNX Runtime', 'Runs the AI models', 'MIT', 'github.com/microsoft/onnxruntime'],
  ['libraw', 'LibRaw', 'Opens RAW files', 'LGPL 2.1 / CDDL 1.0', 'libraw.org'],
  ['lensfun', 'Lensfun database', 'Lens profiles (Lens Corrections)', 'CC BY-SA 3.0 (data)', 'lensfun.github.io'],
  ['electron', 'Electron', 'The desktop app shell', 'MIT', 'electronjs.org'],
];
const fmtSize = b => !b ? '' : b >= 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b >= 1e6 ? Math.round(b / 1e6) + ' MB' : '< 1 MB';
D.settingsBuilders.about = () => {
  loadManifest();
  const m = (aiManifest && aiManifest.models) || {}, total = Object.values(m).reduce((a, x) => a + (x && x.size || 0), 0);
  return ['Lumora Film ' + (D.version || '') + ' for ' + (IS_MAC ? 'Mac' : 'Windows') + '. All AI runs offline on this computer and is included in the app — nothing is uploaded or downloaded later.' + (total ? ' AI models: ' + fmtSize(total) + '.' : ''),
    CREDITS.map(([id, name, what, lic, src]) => {
      const info = m[id], size = info ? fmtSize(info.size) : id === 'lensfun' && aiManifest && aiManifest.lensfun ? aiManifest.lensfun.lenses + ' lenses' : '';
      const missing = ['scene', 'birefnet', 'lama', 'nafnet64', 'nafnet', 'clip', 'yunet', 'subject', 'face'].includes(id) && aiManifest && aiManifest.models && !info;
      return setBtns(name + (size ? ' · ' + size : ''), what + ' · ' + lic + ' licence · free for commercial use' + (missing ? ' · not in this build' : ''),
        [['Licence', () => dialog(name, h('div', { class: 'd-col', style: { gap: '8px', maxWidth: '420px' } }, h('div', null, name + ' is used under the ' + lic + ' licence.'), h('div', { class: 'd-note' }, 'Source: ' + src), h('div', { class: 'd-note' }, 'The licence texts are included with Lumora (ai/ and web/ folders).')), [{ label: 'OK', onclick: () => {} }])]]);
    })];
};

// ------------------------------------------------------------------ the Settings screen
function settingsView() {
  const page = D.settingsPage, b = D.settingsBuilders[page];
  const [sub, rows] = b ? b() : ['', [h('div', { class: 'd-note' }, 'Coming soon.')]];
  const title = (SETTINGS_PAGES.find(p => p[0] === page) || [, 'Settings'])[1];
  return h('div', { class: 'd-body' },
    h('div', { class: 'd-side', style: { width: '220px' } },
      h('div', { class: 'd-scroll d-col', style: { flex: '1', padding: '16px 12px', gap: '2px' } },
        h('button', { class: 'd-amber', style: { textAlign: 'left', padding: '0 10px 12px', fontSize: '13px' }, onclick: closeSettings }, '‹ Back', ' ', h('span', { class: 'd-kbd' }, 'Esc')),
        h('div', { class: 'd-cap', style: { padding: '0 10px 6px' } }, 'Settings'),
        SETTINGS_PAGES.map(([id, t]) => h('button', { class: 'd-src' + (id === page ? ' on' : ''), onclick: () => { D.settingsPage = id; D.settingsMsg = ''; render(); } }, h('span', { class: 'd-grow' }, t))))),
    h('div', { class: 'd-center d-scroll', 'data-keep': 'settings:' + page, style: { background: 'var(--d-bg)' } },
      page === 'keys' && typeof keysPage === 'function' ? keysPage() :
        h('div', { class: 'd-setpage' }, h('h1', null, title), sub ? h('div', { class: 'd-note', style: { fontSize: '13px', marginBottom: '14px' } }, sub) : null, rows,
          D.settingsMsg ? h('div', { class: 'd-setmsg', role: 'status' }, D.settingsMsg) : null)));
}
