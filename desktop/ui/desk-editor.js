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
  const pro = D.module === 'pro';
  const cap = h('div', { class: 'd-caption' }, h('span', { class: 'd-grow', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }),
    S.tab === 'Crop' ? null : zoomButtons(),
    h('button', { class: 'd-btn sm' + (D.ba !== 'off' ? ' amber' : ''), 'aria-pressed': String(D.ba !== 'off'), title: 'Off → split view → full Before (\\ = Before, Y = split)', onclick: cycleBA }, baLabel()),
    pro ? h('button', { class: 'd-btn sm', disabled: !hasImage(), title: 'Open a copy in another app (' + MOD_KEY + 'E)', onclick: e => editInMenu(e.currentTarget) }, D.editInText || 'Edit in… ▾') : null,
    pro ? h('button', { class: 'd-btn sm', disabled: !hasImage(), title: 'A second edit of this photo (' + (IS_MAC ? '⌘' : 'Ctrl+') + "')", onclick: () => makeVirtualCopy() }, 'Virtual copy') : null,
    h('button', { class: 'd-btn sm', disabled: !hasImage() || M.isDefault(S.params), onclick: resetAllEdits, title: 'Reset all edits of this photo' }, pro ? 'Reset all' : 'Reset'));
  const capUpd = () => { cap.firstChild.textContent = captionText(); cap.firstChild.title = captionText() + (S.fullW ? ' · ' + (S.currentIsRaw ? 'RAW · ' : '') + S.fullW + ' × ' + S.fullH : ''); };
  capUpd(); live(capUpd);
  const stage = S.tab === 'Crop' && typeof cropView === 'function' && hasImage()
    ? h('div', { class: 'd-stage', style: { padding: '0' } }, cropView()) : previewArea();
  return h('div', { class: 'd-body' }, left,
    h('div', { class: 'd-center' }, stage, cap, filmstrip()),
    right);
}

/** Edit in… : the external editors (set up in Settings › External editors). */
function editInMenu(anchor) {
  if (typeof externalEditorMenu === 'function') return externalEditorMenu(anchor);
  popupMenu(anchor, [{ label: 'Choose another app…', onclick: () => toast('External editors can be set up in Settings') }]);
}
