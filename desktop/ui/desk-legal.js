/* Lumora Film desktop — terms of use (EULA) and open-source licences.
   First launch: the terms must be agreed to before the app can be used (stored per terms version in desk.terms).
   Settings › About & AI models: "Terms of use" and "Open-source licences" rows. Texts: ui/legal/*.txt. */
'use strict';

const TERMS_VERSION = 1;
const LEGAL = { eula: '', notices: '', loaded: null };

function loadLegal() {
  if (!LEGAL.loaded) {
    const get = n => fetch('legal/' + n).then(r => (r.ok ? r.text() : '')).catch(() => '');
    LEGAL.loaded = Promise.all([get('EULA.txt'), get('NOTICES.txt')]).then(([e, n]) => { LEGAL.eula = e; LEGAL.notices = n; });
  }
  return LEGAL.loaded;
}
function termsInfo() { const t = LS.get('desk.terms', null); return t && t.v >= TERMS_VERSION ? t : null; }
function legalBox(text, height) {
  return h('div', {
    class: 'd-scroll', tabindex: '0',
    style: { height: height + 'px', overflow: 'auto', border: '1px solid var(--d-line)', borderRadius: '8px', background: 'var(--d-field)',
      padding: '12px 14px', fontSize: '12.5px', lineHeight: '1.55', color: 'var(--d-soft)', whiteSpace: 'pre-wrap', userSelect: 'text' },
  }, text || 'Loading…');
}

// ------------------------------------------------------------------ first launch
function showTermsGate() {
  if (termsInfo() || document.getElementById('terms-gate')) return;
  const point = (t, s) => h('div', { style: { padding: '12px', borderRadius: '10px', background: 'var(--d-amber-bg)' } },
    h('div', { style: { fontSize: '13px', fontWeight: '600', color: 'var(--d-text)' } }, t),
    h('div', { style: { marginTop: '4px', fontSize: '12px', lineHeight: '1.4', color: 'var(--d-soft)' } }, s));
  const box = legalBox(LEGAL.eula, 230);
  const agree = h('button', { class: 'd-btn amber', disabled: true, style: { height: '36px', padding: '0 20px', opacity: '0.45' }, onclick: () => {
    LS.set('desk.terms', { v: TERMS_VERSION, at: Date.now() });
    gate.remove();
    render();
  } }, 'Agree & start');
  const check = h('input', { type: 'checkbox', id: 'terms-ok', style: { width: '16px', height: '16px', accentColor: 'var(--d-amber)' },
    onchange: e => { agree.disabled = !e.target.checked; agree.style.opacity = agree.disabled ? '0.45' : '1'; } });
  const quit = h('button', { class: 'd-btn', style: { height: '36px', padding: '0 18px', color: 'var(--d-text)' },
    onclick: () => { if (DESK && DESK.quitApp) DESK.quitApp(); else window.close(); } }, 'Quit');
  const gate = h('div', { id: 'terms-gate', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'terms-title',
    style: { position: 'fixed', inset: '0', zIndex: '100000', background: 'rgba(0,0,0,0.62)', display: 'flex', alignItems: 'center', justifyContent: 'center' } },
    h('div', { style: { width: '560px', maxWidth: 'calc(100vw - 40px)', maxHeight: 'calc(100vh - 40px)', overflow: 'auto', boxSizing: 'border-box', padding: '26px 28px 22px',
      borderRadius: '14px', background: 'var(--d-panel)', border: '1px solid var(--d-line)', boxShadow: '0 24px 60px rgba(0,0,0,0.6)', color: 'var(--d-text)' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '14px' } },
        h('img', { src: LOGO, alt: '', width: '40', height: '40' }),
        h('div', null,
          h('div', { id: 'terms-title', style: { fontSize: '20px', fontWeight: '700' } }, 'Welcome to Lumora Film'),
          h('div', { style: { marginTop: '3px', fontSize: '13px', color: 'var(--d-soft)' } }, 'Please agree to the terms of use to start.'))),
      h('div', { style: { marginTop: '18px', display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: '10px' } },
        point('Free to use', 'Your photos and edits are yours.'),
        point('AI works offline', 'Photos never leave your computer.'),
        point('No copies', 'Share the official link, not the installer.')),
      h('div', { style: { marginTop: '16px' } }, box),
      h('label', { for: 'terms-ok', style: { marginTop: '14px', display: 'flex', alignItems: 'center', gap: '10px', fontSize: '13.5px', cursor: 'pointer' } },
        check, 'I have read and agree to the terms of use'),
      h('div', { style: { marginTop: '18px', display: 'flex', justifyContent: 'flex-end', gap: '10px' } }, quit, agree)));
  document.body.append(gate);
  loadLegal().then(() => { box.textContent = LEGAL.eula || 'The terms could not be loaded. They are also at julian-ymo.github.io/lumora-film'; });
  // Keys must not reach the app behind the gate.
  const keys = e => { if (!document.getElementById('terms-gate')) return removeEventListener('keydown', keys, true);
    if (!gate.contains(e.target)) { e.preventDefault(); e.stopPropagation(); check.focus(); } else if (e.key !== 'Tab' && e.key !== ' ' && e.key !== 'Enter') e.stopPropagation(); };
  addEventListener('keydown', keys, true);
  check.focus();
}

// ------------------------------------------------------------------ Settings › About
function showLegal(which) {
  loadLegal().then(() => {
    const text = which === 'eula' ? LEGAL.eula : LEGAL.notices;
    dialog(which === 'eula' ? 'Terms of use' : 'Open-source licences',
      h('div', { style: { width: '600px', maxWidth: '80vw' } }, legalBox(text, 420)), [{ label: 'Close', onclick: () => {} }]);
  });
}
{
  const about = D.settingsBuilders.about;
  D.settingsBuilders.about = () => {
    const [sub, rows] = about();
    const t = termsInfo();
    const agreed = t && t.at ? ' · you agreed on ' + new Date(t.at).toLocaleDateString() : '';
    return [sub, [
      setBtns('Terms of use', 'End User Licence Agreement, version ' + TERMS_VERSION + agreed, [['View', () => showLegal('eula')]]),
      setBtns('Open-source licences', 'Electron, ONNX Runtime, LibRaw, libheif, Lensfun, the AI models and more', [['View', () => showLegal('notices')]]),
    ].concat(rows)];
  };
}

loadLegal();
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showTermsGate);
else showTermsGate();
