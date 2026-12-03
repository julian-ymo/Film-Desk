/* Lumora Film desktop — 16-bit RAW develop through ai/libraw16.wasm (LibRaw, built in CI from raw16/raw16.cpp).
   Same look as the web's 8-bit develop (raw.js), kept at 16 bits per channel for exports and TIFFs.
   A fresh instance per photo, so a damaged file can't leave anything behind. Works in workers and in Node. */
'use strict';
(function (G) {
  const R = {};
  let modulePromise = null;
  R.load = (src) => modulePromise || (modulePromise = (async () => {
    if (src instanceof Uint8Array || src instanceof ArrayBuffer) return WebAssembly.compile(src);
    const res = await fetch(src || 'ai/libraw16.wasm');
    if (!res.ok) throw new Error('16-bit RAW support is not in this build');
    return WebAssembly.compile(await res.arrayBuffer());
  })().catch(e => { modulePromise = null; throw e; }));
  R.available = async () => { try { await R.load(); return true; } catch (_) { return false; } };

  async function instance() {
    const mod = await R.load();
    let mem = null;
    const ENOSYS = 52, EBADF = 8;
    const wasi = {
      fd_write: (fd, iovs, n, outp) => { const v = new DataView(mem.buffer); let t = 0; for (let i = 0; i < n; i++) t += v.getUint32(iovs + i * 8 + 4, true); v.setUint32(outp, t, true); return 0; },
      fd_close: () => 0, fd_seek: () => EBADF, fd_read: () => EBADF, fd_fdstat_get: () => EBADF, fd_fdstat_set_flags: () => EBADF,
      fd_prestat_get: () => EBADF, fd_prestat_dir_name: () => EBADF, path_open: () => 44,
      environ_sizes_get: (a, b) => { const v = new DataView(mem.buffer); v.setUint32(a, 0, true); v.setUint32(b, 0, true); return 0; },
      environ_get: () => 0, args_sizes_get: (a, b) => { const v = new DataView(mem.buffer); v.setUint32(a, 0, true); v.setUint32(b, 0, true); return 0; }, args_get: () => 0,
      clock_time_get: (id, prec, out) => { new DataView(mem.buffer).setBigUint64(out, BigInt(Date.now()) * 1000000n, true); return 0; },
      proc_exit: code => { throw new Error('RAW decoder stopped (' + code + ')'); },
    };
    const env = { emscripten_notify_memory_growth: () => {} };
    const ns = o => new Proxy(o, { get: (t, k) => t[k] || (() => ENOSYS) });
    const imports = {};
    for (const imp of WebAssembly.Module.imports(mod)) if (!imports[imp.module]) imports[imp.module] = ns(imp.module === 'wasi_snapshot_preview1' ? wasi : imp.module === 'env' ? env : {});
    const inst = await WebAssembly.instantiate(mod, imports);
    mem = inst.exports.memory;
    if (inst.exports._initialize) inst.exports._initialize();
    return { x: inst.exports, mem: () => mem };
  }

  /** bytes (Uint8Array) → { w, h, data: Uint16Array RGB, fullW, fullH }. o: { maxEdge, space (1 sRGB, 8 Rec.2020), linear } */
  R.develop = async function (bytes, o = {}) {
    const ins = await instance(), x = ins.x;
    const strErr = e => { const p = x.fd_strerror(e); const b = new Uint8Array(ins.mem().buffer, p); let s = ''; for (let i = 0; b[i] && i < 200; i++) s += String.fromCharCode(b[i]); return s; };
    try {
      const ptr = x.fd_malloc(bytes.length);
      if (!ptr) throw new Error('Not enough memory for this RAW file');
      new Uint8Array(ins.mem().buffer, ptr, bytes.length).set(bytes);
      const info = new Int32Array(ins.mem().buffer, x.fd_info(ptr, bytes.length), 3).slice();
      if (!info[0]) throw new Error('Not a RAW file this decoder can read (' + strErr(info[2]) + ')');
      const full = Math.max(info[0], info[1]), maxEdge = o.maxEdge || 0;
      const half = maxEdge > 0 && maxEdge * 2 <= full ? 1 : 0;
      const rp = x.fd_develop16(ptr, bytes.length, half, 2, o.space || 1, o.linear ? 1 : 0);
      const res = new Int32Array(ins.mem().buffer, rp, 4).slice();
      if (!res[0]) throw new Error('Could not develop this RAW file (' + strErr(res[3]) + ')');
      const w = res[0], h = res[1], p = res[2];
      const data = new Uint16Array(w * h * 3);
      data.set(new Uint16Array(ins.mem().buffer, p, w * h * 3));
      x.fd_release();
      return { w, h, data, fullW: info[0], fullH: info[1] };
    } catch (e) {
      if (e instanceof WebAssembly.RuntimeError) throw new Error('This RAW file could not be read (' + e.message + ')');
      throw e;
    }
  };
  G.FDR16 = R;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
