/* Lumora Film desktop — GPU speed-up for the colour pass (WebGL2 in the render workers).
   The web engine's colour pass (white balance / exposure, film look, tone, curves, soft clip, saturation and vibrance
   in OKLab, Color Chrome, HSL, fade) is the slowest step on big photos. This file runs the same maths as a WebGL2
   shader — using the engine's own prepared values, film table and lookup tables, so the result is the same — and
   falls back to the CPU when WebGL2 is missing, the photo is too wide, or the self-check finds any difference.
   The engine's private steps are reached by loading a second copy of engine.js that also exports them
   (the gh-pages file itself is never changed). Settings › Performance › GPU speed-up turns it on or off. */
'use strict';
(function () {
  const G = self, E = G.FDE, M = G.FDM;
  const GPU = { on: true, ok: null, why: '', renderer: '', ms: 0 };
  G.FDGPU = GPU;
  // ---------------------------------------------------------------- the engine's private steps
  let X = null;
  try {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'web/engine.js?v=12', false); xhr.send();
    let src = xhr.status === 200 || xhr.status === 0 ? xhr.responseText : '';
    const mark = 'G.FDE = E;';
    if (!src.includes(mark)) throw new Error('engine layout changed');
    src = src.replace(mark, 'G.__FDE_X = { prepare, colorPass, applyDetail, applyGlow, finishPass, filmLut, toGamma, toLinearF, LUT_N, ENC, CURVE_LUT };');
    const holder = {};
    (new Function('self', 'globalThis', src))(Object.assign(holder, { FDM: M }), holder);
    X = holder.__FDE_X || null;
    if (!X || typeof X.colorPass !== 'function') throw new Error('engine steps not found');
  } catch (e) { GPU.ok = false; GPU.why = 'engine: ' + (e.message || e); }

  // ---------------------------------------------------------------- WebGL2
  const VS = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0.0, 1.0); }`;
  const FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform sampler2D uImg, uStep1, uLut, uCurves, uTabs;
uniform int uY0;
uniform float uStrength; uniform bool uClipLook, uUseLut;
uniform float uHl, uSh, uProHi, uProSh, uProWh, uProBl, uProContrast;
uniform bool uCurveOn, uHasY, uHasR, uHasG, uHasB, uLinked;
uniform float uMixY, uMixR, uMixG, uMixB;
uniform bool uSoftOn; uniform vec3 uOutLow, uOutHigh, uLsKnee;
uniform float uColorMul, uProSat, uVib, uCc, uCcb, uFade;
uniform bool uHslOn; uniform float uHueShift[8], uSatShift[8], uLumShift[8];
out vec4 o;
const float RAD = 57.29577951308232;
float tab(int base, int i) { return texelFetch(uTabs, ivec2(i % 1024, base + i / 1024), 0).r; }
float enc1(float v) { v = v < 0.0 ? 0.0 : v > 1.0 ? 1.0 : v; return tab(0, int(v * 4096.0)); }
float lin1(float v) { v = v < 0.0 ? 0.0 : v > 1.0 ? 1.0 : v; return tab(5, int(v * 4096.0)); }
float luma(vec3 c) { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
float smooth1(float e0, float e1, float x) { float t = clamp((x - e0) / (e1 - e0), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
float sCurve(float x, float k) { float c = clamp(x, 0.0, 1.0); return c + k * (c - 0.5) * 4.0 * c * (1.0 - c); }
int ci(float v) { return int(clamp(v, 0.0, 1.0) * 1023.0 + 0.5); }
float curve(int row, float v) { return texelFetch(uCurves, ivec2(ci(v), row), 0).r; }
vec3 L(int r, int g, int b) { return texelFetch(uLut, ivec2(r + g * 49, b), 0).rgb; }
vec3 lutLook(vec3 c) {
  vec3 f = clamp(c, 0.0, 1.0) * 48.0; ivec3 i = ivec3(f); i = min(i, ivec3(47)); vec3 t = f - vec3(i);
  vec3 c00 = L(i.r, i.g, i.b) + (L(i.r + 1, i.g, i.b) - L(i.r, i.g, i.b)) * t.r;
  vec3 c10 = L(i.r, i.g + 1, i.b) + (L(i.r + 1, i.g + 1, i.b) - L(i.r, i.g + 1, i.b)) * t.r;
  vec3 c01 = L(i.r, i.g, i.b + 1) + (L(i.r + 1, i.g, i.b + 1) - L(i.r, i.g, i.b + 1)) * t.r;
  vec3 c11 = L(i.r, i.g + 1, i.b + 1) + (L(i.r + 1, i.g + 1, i.b + 1) - L(i.r, i.g + 1, i.b + 1)) * t.r;
  vec3 c0 = c00 + (c10 - c00) * t.g, c1 = c01 + (c11 - c01) * t.g;
  return c0 + (c1 - c0) * t.b;
}
// tanh written out: some drivers compute tanh(x) as a ratio of exponentials that overflows to NaN for big x.
float tanh1(float x) { x = clamp(x, -12.0, 12.0); float e = exp(2.0 * x); return (e - 1.0) / (e + 1.0); }
float cbrt1(float x) { return x < 0.0 ? -pow(-x, 1.0 / 3.0) : pow(x, 1.0 / 3.0); }
vec3 toOklab(vec3 c) {
  float l = cbrt1(0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b);
  float m = cbrt1(0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b);
  float s = cbrt1(0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b);
  return vec3(0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s);
}
vec3 fromOklab(float L0, float a, float b) {
  float l_ = L0 + 0.3963377774 * a + 0.2158037573 * b, m_ = L0 - 0.1055613458 * a - 0.0638541728 * b, s_ = L0 - 0.0894841775 * a - 1.2914855480 * b;
  float l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_;
  return vec3(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s);
}
bool inGamut(float L0, float ua, float ub, float c) {
  vec3 t = fromOklab(L0, ua * c, ub * c); float e = 1e-4;
  return t.r >= -e && t.r <= 1.0 + e && t.g >= -e && t.g <= 1.0 + e && t.b >= -e && t.b <= 1.0 + e;
}
float softGamut(float L0, float ua, float ub, float c, float target) {
  if (inGamut(L0, ua, ub, target * 1.35)) return target;
  float lo = c, hi = max(target * 1.35, c + 1e-4);
  for (int i = 0; i < 12; i++) { float mid = (lo + hi) * 0.5; if (inGamut(L0, ua, ub, mid)) lo = mid; else hi = mid; }
  float cMax = lo, knee = max(c, 0.72 * cMax);
  if (target <= knee || cMax - knee < 1e-5) return min(target, cMax);
  float span = cMax - knee;
  return knee + span * tanh1((target - knee) / span);
}
float softClip(float v, int ch) {
  float x = v, ls = uLsKnee[ch];
  if (ls > 0.0 && x < ls) x = ls - ls * tanh1((ls - x) / ls);
  return uOutLow[ch] + (uOutHigh[ch] - uOutLow[ch]) * clamp(x, 0.0, 1.0);
}
vec3 rgbToHsv(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b)), d = mx - mn, h;
  if (d == 0.0) h = 0.0; else if (mx == c.r) h = 60.0 * ((c.g - c.b) / d); else if (mx == c.g) h = 60.0 * ((c.b - c.r) / d + 2.0); else h = 60.0 * ((c.r - c.g) / d + 4.0);
  if (h < 0.0) h += 360.0;
  return vec3(h, mx == 0.0 ? 0.0 : d / mx, mx);
}
vec3 hsvToRgb(float h, float s, float v) {
  float c = v * s, hp = h / 60.0, x = c * (1.0 - abs(mod(hp, 2.0) - 1.0)), m = v - c; vec3 r;
  int k = int(hp);
  if (k == 0) r = vec3(c, x, 0); else if (k == 1) r = vec3(x, c, 0); else if (k == 2) r = vec3(0, c, x); else if (k == 3) r = vec3(0, x, c); else if (k == 4) r = vec3(x, 0, c); else r = vec3(c, 0, x);
  return r + m;
}
const float HC[8] = float[8](0.0, 30.0, 60.0, 120.0, 180.0, 225.0, 275.0, 320.0);
float to8(float v) { return v <= 0.0 ? 0.0 : v >= 1.0 ? 255.0 : floor(v * 255.0 + 0.5); }
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy); px.y += uY0;
  ivec3 d = ivec3(round(texelFetch(uImg, ivec2(px.x, px.y - uY0), 0).rgb * 255.0));
  float r = texelFetch(uStep1, ivec2(d.r, 0), 0).r, g = texelFetch(uStep1, ivec2(d.g, 1), 0).r, b = texelFetch(uStep1, ivec2(d.b, 2), 0).r;
  if (uStrength > 0.0 && uUseLut) {
    vec3 s = lutLook(vec3(r, g, b));
    if (uClipLook) s = clamp(s, 0.0, 1.0);
    r += (s.r - r) * uStrength; g += (s.g - g) * uStrength; b += (s.b - b) * uStrength;
  }
  float lum = clamp(luma(vec3(r, g, b)), 0.0, 1.0), dL = 0.0;
  if (uHl != 0.0) dL += uHl * 0.045 * smooth1(0.45, 1.0, lum);
  if (uSh != 0.0) dL -= uSh * 0.045 * (1.0 - smooth1(0.0, 0.55, lum));
  if (uProHi != 0.0) dL += uProHi * 0.22 * smooth1(0.45, 1.0, lum);
  if (uProSh != 0.0) dL += uProSh * 0.22 * (1.0 - smooth1(0.0, 0.55, lum));
  if (uProWh != 0.0) dL += uProWh * 0.15 * smooth1(0.7, 1.0, lum);
  if (uProBl != 0.0) dL += uProBl * 0.12 * (1.0 - smooth1(0.0, 0.3, lum));
  r += dL; g += dL; b += dL;
  if (uProContrast != 0.0) { r = sCurve(r, uProContrast); g = sCurve(g, uProContrast); b = sCurve(b, uProContrast); }
  if (uCurveOn) {
    if (uHasY && uMixY > 0.0) {
      if (uLinked) { r += (curve(0, r) - r) * uMixY; g += (curve(0, g) - g) * uMixY; b += (curve(0, b) - b) * uMixY; }
      else { float yl = clamp(luma(vec3(r, g, b)), 0.0, 1.0), dy = (curve(0, yl) - yl) * uMixY; r += dy; g += dy; b += dy; }
    }
    if (uHasR && uMixR > 0.0) r += (curve(1, r) - r) * uMixR;
    if (uHasG && uMixG > 0.0) g += (curve(2, g) - g) * uMixG;
    if (uHasB && uMixB > 0.0) b += (curve(3, b) - b) * uMixB;
  }
  if (uSoftOn) { r = softClip(r, 0); g = softClip(g, 1); b = softClip(b, 2); }
  if (uColorMul != 1.0 || uProSat != 0.0 || uVib != 0.0) {
    r = clamp(r, 0.0, 1.0); g = clamp(g, 0.0, 1.0); b = clamp(b, 0.0, 1.0);
    vec3 lab = toOklab(vec3(lin1(r), lin1(g), lin1(b)));
    float ll = lab.x, la = lab.y, lb = lab.z, c = sqrt(la * la + lb * lb);
    if (c > 1e-5) {
      float f = uColorMul, sat = clamp(c / 0.22, 0.0, 1.0), skin = 0.0;
      if (uProSat > 0.0 || uVib > 0.0) { float hue = atan(lb, la) * RAD; if (hue < 0.0) hue += 360.0; skin = clamp(1.0 - abs(hue - 55.0) / 30.0, 0.0, 1.0); }
      if (uProSat > 0.0) f *= 1.0 + uProSat * (0.4 + 0.6 * (1.0 - sat) * (1.0 - sat)) * (1.0 - 0.5 * skin);
      else if (uProSat < 0.0) f *= 1.0 + uProSat;
      if (uVib != 0.0) { if (uVib > 0.0) f *= 1.0 + uVib * (1.0 - sat) * (1.0 - sat) * (1.0 - 0.6 * skin); else f *= 1.0 + uVib * (0.2 + 0.45 * sat); }
      f = max(f, 0.0);
      float ct = c * f;
      if (ct > c) ct = softGamut(ll, la / c, lb / c, c, ct);
      float k = ct / c;
      vec3 rgb = fromOklab(ll, la * k, lb * k);
      r = enc1(rgb.r); g = enc1(rgb.g); b = enc1(rgb.b);
    }
  }
  if (uCc > 0.0 || uCcb > 0.0) {
    float mx = max(r, max(g, b)), cs = clamp(mx - min(r, min(g, b)), 0.0, 1.0);
    if (uCc > 0.0) { float f = 1.0 - uCc * cs * cs * (0.5 + 0.5 * clamp(mx, 0.0, 1.0)); r *= f; g *= f; b *= f; }
    if (uCcb > 0.0) { float bl = clamp((b - max(r, g)) * 3.0, 0.0, 1.0); if (bl > 0.0) { float f = 1.0 - uCcb * bl; r *= f; g *= f; b *= 1.0 - uCcb * bl * 0.55; } }
  }
  if (uHslOn) {
    vec3 hsv = rgbToHsv(clamp(vec3(r, g, b), 0.0, 1.0));
    float hh = hsv.x, dh = 0.0, ds = 0.0, dl = 0.0;
    for (int k = 0; k < 8; k++) { float dd = abs(hh - HC[k]); if (dd > 180.0) dd = 360.0 - dd; float wgt = 1.0 - dd / 45.0; if (wgt > 0.0) { dh += wgt * uHueShift[k]; ds += wgt * uSatShift[k]; dl += wgt * uLumShift[k]; } }
    if (dh != 0.0 || ds != 0.0 || dl != 0.0) {
      float nh = hh + dh; if (nh < 0.0) nh += 360.0; if (nh >= 360.0) nh -= 360.0;
      float ns = clamp(hsv.y * (1.0 + ds), 0.0, 1.0), nv = clamp(hsv.z * (1.0 + dl * hsv.y), 0.0, 1.0);
      vec3 c2 = hsvToRgb(nh, ns, nv); r = c2.r; g = c2.g; b = c2.b;
    }
  }
  if (uFade > 0.0) { r = uFade + r * (1.0 - uFade); g = uFade + g * (1.0 - uFade); b = uFade + b * (1.0 - uFade); }
  o = vec4(to8(r), to8(g), to8(b), 255.0) / 255.0;
}`;
  let gl = null, prog = null, loc = {}, texs = {}, maxSize = 0, tabsReady = false, lutKey = null, curveKey = null;
  function setup() {
    if (gl || GPU.ok === false) return !!gl;
    try {
      if (typeof OffscreenCanvas === 'undefined') throw new Error('no OffscreenCanvas');
      const cv = new OffscreenCanvas(16, 16);
      gl = cv.getContext('webgl2', { antialias: false, depth: false, stencil: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 is not available');
      const sh = (type, srcText) => { const s = gl.createShader(type); gl.shaderSource(s, srcText); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; };
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
      gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(prog, i), name = u.name.replace(/\[0\]$/, ''); loc[name] = gl.getUniformLocation(prog, u.name); }
      const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      GPU.renderer = String(dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
      ['uImg', 'uStep1', 'uLut', 'uCurves', 'uTabs'].forEach((nm, i) => { texs[nm] = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, texs[nm]); setNearest(); gl.uniform1i(loc[nm], i); });
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.pixelStorei(gl.PACK_ALIGNMENT, 1);
      gl.canvas.addEventListener && gl.canvas.addEventListener('webglcontextlost', () => { GPU.ok = false; GPU.why = 'the graphics driver reset'; });
      return true;
    } catch (e) { gl = null; GPU.ok = false; GPU.why = e.message || String(e); return false; }
  }
  function setNearest() { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  function upload(name, unit, w, h, ifmt, fmt, type, data) { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, texs[name]); gl.texImage2D(gl.TEXTURE_2D, 0, ifmt, w, h, 0, fmt, type, data); }
  function uploadTabs() {
    if (tabsReady) return;
    const t = new Float32Array(1024 * 10);
    for (let i = 0; i <= X.ENC; i++) { t[i] = X.toGamma[i]; t[5 * 1024 + i] = X.toLinearF[i]; }
    upload('uTabs', 4, 1024, 10, gl.R32F, gl.RED, gl.FLOAT, t);
    tabsReady = true;
  }
  /** Runs the colour pass on the GPU. Returns false when it cannot (the caller uses the CPU). */
  function gpuColorPass(img, q, simIndex) {
    if (!setup() || img.w > maxSize) return false;
    uploadTabs();
    const s1 = new Float32Array(256 * 3); s1.set(q.step1[0], 0); s1.set(q.step1[1], 256); s1.set(q.step1[2], 512);
    upload('uStep1', 1, 256, 3, gl.R32F, gl.RED, gl.FLOAT, s1);
    const useLut = q.strength > 0;
    if (useLut) {
      const lut = X.filmLut(q, simIndex);
      if (lutKey !== lut) {
        const N = X.LUT_N, t = new Float32Array(N * N * N * 4);
        for (let i = 0, j = 0; i < N * N * N; i++, j += 4) { t[j] = lut[i * 3]; t[j + 1] = lut[i * 3 + 1]; t[j + 2] = lut[i * 3 + 2]; t[j + 3] = 1; }
        upload('uLut', 2, N * N, N, gl.RGBA32F, gl.RGBA, gl.FLOAT, t); lutKey = lut;
      }
    }
    const ck = [q.lutY, q.lutR, q.lutG, q.lutB];
    if (q.curveOn && (!curveKey || ck.some((c, i) => c !== curveKey[i]))) {
      const t = new Float32Array(X.CURVE_LUT * 4);
      ck.forEach((c, row) => { if (c) t.set(c, row * X.CURVE_LUT); });
      upload('uCurves', 3, X.CURVE_LUT, 4, gl.R32F, gl.RED, gl.FLOAT, t); curveKey = ck;
    } else if (!curveKey) { upload('uCurves', 3, X.CURVE_LUT, 4, gl.R32F, gl.RED, gl.FLOAT, new Float32Array(X.CURVE_LUT * 4)); curveKey = [null, null, null, null]; }
    if (!useLut && lutKey == null) { upload('uLut', 2, 1, 1, gl.RGBA32F, gl.RGBA, gl.FLOAT, new Float32Array(4)); lutKey = 0; }
    const u1 = (n, v) => gl.uniform1f(loc[n], v), ub = (n, v) => gl.uniform1i(loc[n], v ? 1 : 0);
    u1('uStrength', q.strength); ub('uClipLook', useLut && !q.sim.mono); ub('uUseLut', useLut);
    u1('uHl', q.hl); u1('uSh', q.sh); u1('uProHi', q.proHi); u1('uProSh', q.proSh); u1('uProWh', q.proWh); u1('uProBl', q.proBl); u1('uProContrast', q.proContrast);
    ub('uCurveOn', q.curveOn); ub('uHasY', q.lutY); ub('uHasR', q.lutR); ub('uHasG', q.lutG); ub('uHasB', q.lutB); ub('uLinked', q.linked);
    u1('uMixY', q.mixY); u1('uMixR', q.mixR); u1('uMixG', q.mixG); u1('uMixB', q.mixB);
    ub('uSoftOn', q.softOn); gl.uniform3fv(loc.uOutLow, q.outLow); gl.uniform3fv(loc.uOutHigh, q.outHigh); gl.uniform3fv(loc.uLsKnee, q.lsKnee);
    u1('uColorMul', q.colorMul); u1('uProSat', q.proSat); u1('uVib', q.vib); u1('uCc', q.cc); u1('uCcb', q.ccb); u1('uFade', q.fade);
    ub('uHslOn', q.hslOn); gl.uniform1fv(loc.uHueShift, q.hueShift); gl.uniform1fv(loc.uSatShift, q.satShift); gl.uniform1fv(loc.uLumShift, q.lumShift);
    // In strips, so big photos fit in the GPU's limits and memory.
    const w = img.w, h = img.h, d = img.data, rows = Math.max(1, Math.min(h, maxSize, Math.floor(16e6 / w)));
    for (let y0 = 0; y0 < h; y0 += rows) {
      const n = Math.min(rows, h - y0);
      if (gl.canvas.width !== w || gl.canvas.height !== n) { gl.canvas.width = w; gl.canvas.height = n; }
      gl.viewport(0, 0, w, n);
      upload('uImg', 0, w, n, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, d.subarray(y0 * w * 4, (y0 + n) * w * 4));
      gl.uniform1i(loc.uY0, 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      // Fragment row y reads texture row y and readPixels returns rows from y = 0, so the order is kept.
      gl.readPixels(0, 0, w, n, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(d.buffer, d.byteOffset + y0 * w * 4, w * n * 4));
    }
    if (gl.isContextLost()) { GPU.ok = false; GPU.why = 'the graphics driver reset'; return false; }
    return true;
  }

  // ---------------------------------------------------------------- self-check against the CPU
  function selfCheck() {
    if (GPU.ok !== null) return GPU.ok;
    if (!setup()) return false;
    try {
      const w = 320, h = 240, base = E.newImage(w, h);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4; base.data[o] = x * 255 / w; base.data[o + 1] = y * 255 / h; base.data[o + 2] = ((x ^ y) * 3) & 255; base.data[o + 3] = 255; }
      const st = E.computeStats(base), d0 = M.defaults();
      const mono = Math.max(0, M.FILM_SIMS.findIndex(s => s.mono));
      const sets = [d0, Object.assign({}, d0, { saturation: 40, vibrance: 30, contrast: 30 }), Object.assign({}, d0, { sim: mono, monoWC: 3, monoMG: -2 }),
        Object.assign({}, d0, { hslHue: [20, 0, -15, 0, 10, 0, 0, 0], hslSat: [0, 30, 0, -20, 0, 0, 40, 0], hslLum: [0, 0, 20, 0, 0, -30, 0, 0], colorChrome: 2, colorChromeBlue: 1, fade: 30 }),
        Object.assign({}, d0, { curveY: [0, 0.1, 0.5, 0.6, 1, 0.9], curveR: [0, 0, 0.5, 0.55, 1, 1], highlights: 40, shadows: -30, whites: 20, blacks: -20, saturation: -40, simStrength: 0.6 }),
        Object.assign({}, d0, { color: 3, vibrance: -40, temp: 30, tint: -20, exposureThirds: 2 }), Object.assign({}, d0, { softLow: 6, softHigh: 90, softLS: 35, saturation: 60 })];
      let worst = 0, mean = 0;
      for (const p of sets) {
        const a = { w, h, data: new Uint8ClampedArray(base.data) }, b = { w, h, data: new Uint8ClampedArray(base.data) };
        const q = X.prepare(p, st), si = Math.max(0, Math.min(p.sim, M.FILM_SIMS.length - 1));
        X.colorPass(a, q, si);
        if (!gpuColorPass(b, X.prepare(p, st), si)) throw new Error('GPU pass failed');
        let sum = 0, at = -1, sw = 0;
        for (let i = 0; i < a.data.length; i++) { const df = Math.abs(a.data[i] - b.data[i]); sum += df; if (df > sw) { sw = df; at = i; } }
        worst = Math.max(worst, sw); mean = Math.max(mean, sum / a.data.length);
        sets.res = (sets.res || []).concat([[Math.round(sum / a.data.length * 100) / 100, sw, at >= 0 ? [at >> 2, Array.from(base.data.slice(at & ~3, (at & ~3) + 3)), Array.from(a.data.slice(at & ~3, (at & ~3) + 3)), Array.from(b.data.slice(at & ~3, (at & ~3) + 3))] : null]]);
      }
      GPU.check = { worst, mean: Math.round(mean * 1000) / 1000, sets: sets.res };
      GPU.ok = worst <= 3 && mean < 0.1;
      if (!GPU.ok) GPU.why = 'GPU result differs from the CPU (max ' + worst + ')';
    } catch (e) { GPU.ok = false; GPU.why = e.message || String(e); }
    return GPU.ok;
  }

  // ---------------------------------------------------------------- the render, with the colour pass on the GPU
  if (X) {
    const cpuRender = E.render;
    E.render = function (src, p, stats, detail = true) {
      if (!GPU.on) return cpuRender(src, p, stats, detail);
      const img = E.applyGeometry(src, p), n = img.w * img.h;
      const q = X.prepare(p, stats), si = Math.max(0, Math.min(p.sim, M.FILM_SIMS.length - 1));
      const t0 = Date.now();
      // Small pictures stay on the CPU (the engine computes their film look exactly instead of from its table).
      if (n <= 60000 || !selfCheck() || !gpuColorPass(img, q, si)) X.colorPass(img, q, si);
      GPU.ms = Date.now() - t0;
      if (detail) X.applyDetail(img, p);
      if (p.glow > 0) X.applyGlow(img, p);
      if (p.grain > 0 || p.vignette !== 0) X.finishPass(img, p);
      return img;
    };
  }
  GPU.selfCheck = selfCheck;
})();
