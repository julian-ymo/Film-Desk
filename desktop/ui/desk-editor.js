/* Lumora Film desktop — the editor frame shared by Q Menu and Pro Edit: toolbar (Before/After,
   Undo/Redo, Reset, Copy/Paste edits, Export), the photo, its caption and the Library filmstrip. */
'use strict';

function resetAllEdits() {
  if (!hasImage() || M.isDefault(S.params)) return;
  if (S.sheet) doneSheet(true);
  change(M.defaults());
  toast('Reset all edits', () => undo());
}
function editorView(left, right) {
  if (S.currentId == null || !itemById(S.currentId)) {
    return h('div', { class: 'd-body' }, h('div', { class: 'd-center' }, h('div', { class: 'd-stage' },
      h('div', { class: 'd-placeholder' }, h('div', { style: { fontSize: '15px', color: 'var(--d-text)', marginBottom: '6px' } }, 'No photo open'),
        'Double-click a photo in the Library to edit it.', h('br'), h('button', { class: 'd-btn', style: { marginTop: '12px' }, onclick: () => setModule('import') }, 'Go to Library')))));
  }
  const canUndo = S.undo.length > 0 || !M.equals(S.params, S.committed);
  const kbd = t => h('span', { class: 'd-kbd' }, t);
  const bar = h('div', { class: 'd-bar' },
    h('button', { class: 'd-btn' + (D.ba !== 'off' ? ' amber' : ''), 'aria-pressed': String(D.ba !== 'off'), title: 'Off → split view → full Before (\\ = Before, Y = split)', onclick: cycleBA }, baLabel(), kbd('\\ · Y')),
    h('button', { class: 'd-btn', disabled: !canUndo, onclick: undo, title: 'Undo' }, 'Undo', kbd(MOD_KEY + 'Z')),
    h('button', { class: 'd-btn', disabled: !S.redo.length, onclick: redo, title: 'Redo' }, 'Redo', kbd(IS_MAC ? '⇧⌘Z' : 'Ctrl+Y')),
    h('button', { class: 'd-btn', disabled: !hasImage() || M.isDefault(S.params), onclick: resetAllEdits, title: 'Reset all edits of this photo' }, 'Reset'),
    h('div', { class: 'd-grow' }),
    h('button', { class: 'd-btn', disabled: !hasImage(), onclick: copyCurrent }, 'Copy edits'),
    h('button', { class: 'd-btn', disabled: !(S.clipboard && hasImage()), title: S.clipboard ? 'From ' + S.clipboard.fromName : '', onclick: () => pasteCurrent(new Set(D.pasteParts)) }, 'Paste edits'),
    h('button', { class: 'd-btn outline', disabled: !hasImage(), onclick: () => { S.exportTargets = []; setModule('export'); } }, 'Export…'));
  const cap = h('div', { class: 'd-caption' }, h('span', { class: 'd-grow', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }),
    h('span', { class: 'd-mono', style: { fontSize: '11px' } }, (S.currentIsRaw ? 'RAW · ' : '') + (S.fullW ? S.fullW + ' × ' + S.fullH : '')),
    S.tab === 'Crop' ? null : zoomButtons());
  const capUpd = () => { cap.firstChild.textContent = captionText(); };
  capUpd(); live(capUpd);
  const stage = S.tab === 'Crop' && typeof cropView === 'function' && hasImage()
    ? h('div', { class: 'd-stage', style: { padding: '0' } }, cropView()) : previewArea();
  return h('div', { class: 'd-body' }, left,
    h('div', { class: 'd-center' }, bar, stage, cap, filmstrip()),
    right);
}
