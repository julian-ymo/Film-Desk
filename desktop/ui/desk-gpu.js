/* Lumora Film desktop — GPU speed-up switch (Settings › Performance): tells every render worker whether to run
   the colour pass on the graphics card (engine-gpu.js), and shows whether it is in use. The native AI models use
   the GPU through ONNX Runtime (DirectML on Windows, Core ML on Mac) with the same switch (desk-ai.js). */
'use strict';
D.gpuInfo = null;
function gpuWorkers() { return [W.main, W.thumbs, W.exportW, W.rawW].filter(Boolean); }
function gpuBroadcast() { const on = !D.set || D.set.gpu !== false; gpuWorkers().forEach(w => w.postMessage({ type: 'gpu', on })); }
// Workers made later (export, RAW) get the switch before their first job.
const gpuOrigRun = W.run;
W.run = function (target, msg, transfer, onThumb) {
  const on = !D.set || D.set.gpu !== false;
  if (target === 'export' && !this.exportW) { this.exportW = new Worker('worker.js?v=12'); this.exportW.onmessage = e => this.route(e.data); this.exportW.postMessage({ type: 'gpu', on }); }
  if (target === 'raw' && !this.rawW) { this.rawW = new Worker('worker.js?v=12'); this.rawW.onmessage = e => this.route(e.data); this.rawW.postMessage({ type: 'gpu', on }); }
  return gpuOrigRun.call(this, target, msg, transfer, onThumb);
};
async function gpuRefresh() {
  try { const r = await W.run('thumbs', { type: 'gpuInfo' }); D.gpuInfo = r.gpu || null; } catch (_) { D.gpuInfo = null; }
  if (D.settingsPage === 'perf') render();
}
const gpuName = r => { const m = /^ANGLE \((.*)\)$/.exec(r || ''); const parts = m ? m[1].split(', ') : [r || 'graphics card']; return (parts[1] || parts[0]).replace(/\s*(Direct3D|\(0x|vs_).*$/, '').slice(0, 60) || 'graphics card'; };
const gpuStatus = () => {
  const g = D.gpuInfo;
  if (D.set.gpu === false) return 'Off — everything runs on the processor';
  if (!g) return 'Checking the graphics card…';
  if (g.ok) return 'In use · ' + gpuName(g.renderer) + ' · checked against the processor';
  return 'Not available here (' + (g.why || 'no WebGL2') + ') — the processor is used';
};
// Settings › Performance, with the status under the switch.
const gpuPerfOrig = D.settingsBuilders.perf;
D.settingsBuilders.perf = () => {
  if (!D.gpuInfo && D.set.gpu !== false) gpuRefresh();
  const [sub, rows] = gpuPerfOrig();
  rows[0] = setTog('GPU speed-up', 'Uses the graphics card for the heavy steps and the AI when it can · ' + gpuStatus(), 'gpu', () => { gpuBroadcast(); D.gpuInfo = null; gpuRefresh(); });
  return [sub, rows];
};
(function gpuStart() { if (W.main) gpuBroadcast(); else setTimeout(gpuStart, 500); })();
