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
      // Call first, then take the memory: the call can grow the WebAssembly memory, which replaces its buffer
      // (taking the buffer first broke big files — about 30 MB and up — with "detached ArrayBuffer").
      const ip = x.fd_info(ptr, bytes.length);
      const info = new Int32Array(ins.mem().buffer, ip, 3).slice();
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
  /** A small uncompressed 16-bit CFA DNG (RGGB, camera colours = linear sRGB) with a smooth gradient — for self-tests. */
  R.testDng = function (w = 384, h = 256) {
    const px = new Uint16Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const t = x / (w - 1), r = 0.05 + 0.5 * t, g = 0.05 + 0.4 * t + 0.1 * y / h, b = 0.08 + 0.3 * t;
      px[y * w + x] = Math.round(((y & 1) === 0 ? ((x & 1) === 0 ? r : g) : ((x & 1) === 0 ? g : b)) * 60000);
    }
    const SHORT = 3, LONG = 4, RATIONAL = 5, SRATIONAL = 10, ASCII = 2, BYTE = 1, SZ = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 10: 8 };
    const m = [3.2406, -1.5372, -0.4986, -0.9689, 1.8758, 0.0415, 0.0557, -0.2040, 1.0570];
    const tags = [[254, LONG, [0]], [256, LONG, [w]], [257, LONG, [h]], [258, SHORT, [16]], [259, SHORT, [1]], [262, SHORT, [32803]], [271, ASCII, 'Lumora'], [272, ASCII, 'Test'],
      [273, LONG, [0]], [274, SHORT, [1]], [277, SHORT, [1]], [278, LONG, [h]], [279, LONG, [w * h * 2]], [284, SHORT, [1]], [33421, SHORT, [2, 2]], [33422, BYTE, [0, 1, 1, 2]],
      [50706, BYTE, [1, 4, 0, 0]], [50708, ASCII, 'Lumora Test'], [50714, LONG, [0]], [50717, LONG, [65535]], [50721, SRATIONAL, m.flatMap(v => [Math.round(v * 10000), 10000])],
      [50728, RATIONAL, [1, 1, 1, 1, 1, 1]], [50778, SHORT, [21]]];
    const enc = (type, vals) => {
      if (type === ASCII) { const a = Array.from(vals + '\0', c => c.charCodeAt(0)); return new Uint8Array(a); }
      const per = type === RATIONAL || type === SRATIONAL ? 4 : SZ[type], b = new Uint8Array(vals.length * per), v = new DataView(b.buffer);
      vals.forEach((x, i) => { if (per === 1) v.setUint8(i, x); else if (per === 2) v.setUint16(i * 2, x, true); else if (type === SRATIONAL) v.setInt32(i * 4, x, true); else v.setUint32(i * 4, x, true); });
      return b;
    };
    const list = tags.map(([tag, type, vals]) => { const bytes = enc(type, vals); return { tag, type, bytes, count: type === ASCII ? bytes.length : type === RATIONAL || type === SRATIONAL ? vals.length / 2 : vals.length }; });
    let off = 8 + 2 + list.length * 12 + 4;
    for (const t of list) if (t.bytes.length > 4) { t.off = off; off += t.bytes.length + (t.bytes.length & 1); }
    list.find(t => t.tag === 273).bytes = enc(LONG, [off]);
    const out = new Uint8Array(off + px.length * 2), dv = new DataView(out.buffer);
    out[0] = out[1] = 0x49; dv.setUint16(2, 42, true); dv.setUint32(4, 8, true); dv.setUint16(8, list.length, true);
    list.forEach((t, i) => {
      const p = 10 + i * 12; dv.setUint16(p, t.tag, true); dv.setUint16(p + 2, t.type, true); dv.setUint32(p + 4, t.count, true);
      if (t.bytes.length > 4) { dv.setUint32(p + 8, t.off, true); out.set(t.bytes, t.off); } else out.set(t.bytes, p + 8);
    });
    out.set(new Uint8Array(px.buffer), off);
    return out;
  };
  G.FDR16 = R;
})(typeof self !== 'undefined' ? self : typeof globalThis !== 'undefined' ? globalThis : this);
