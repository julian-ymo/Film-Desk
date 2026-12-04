// Lumora Film desktop — the big offline AI runs here, in its own background process (Electron utilityProcess),
// never in the app's main process: loading or running a model there (BiRefNet, NAFNet…) froze the whole window
// ("Not Responding") for up to a minute. Messages: { id, cmd: 'info' | 'run', args } → { id, r } or { id, error }.
'use strict';
const native = require('./ai-native.js');
const port = process.parentPort;
port.on('message', async e => {
  const { id, cmd, args } = e.data || {};
  try {
    const r = cmd === 'info' ? native.info() : cmd === 'run' ? await native.run(args[0], args[1], args[2] || {}) : null;
    port.postMessage({ id, r });
  } catch (err) {
    port.postMessage({ id, error: String((err && err.message) || err) });
  }
});
