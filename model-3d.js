/* ============================================================================================================
   model-3d.js
   What it does:    3D model of the machine or part (STL file). Guide info → 3D model: add an STL file, see it
                   turn in a preview, turn it upright, remove it. In VR mode the model stands on a turntable in
                   the room (vr-mode.js draws it with the functions here).
   Change here:     Texts in MODEL_TEXT, the colour MODEL_COLOR, the detail limit MODEL_MAX_TRIANGLES.
   Edit with care: change texts and values, not the structure.
   Technical note:  Reads binary and text STL. STL has no units and no colours: the model is scaled to a fixed
                   display size and painted in one colour. The file is kept in the device's storage like the
                   videos (key "m:<id>") and never uploaded. Plain WebGL 1, no libraries.
   ============================================================================================================ */

const MODEL_TEXT = {
  title: '3D model',
  hint: 'An STL file of the machine or part, e.g. exported from CAD. It is shown in VR mode on a turntable. It stays on this device and is not part of edit files: send it along like the videos.',
  add: 'Add 3D model (STL)',
  replace: 'Replace',
  turn: 'Turn model',
  remove: 'Remove',
  reading: 'Reading the 3D model…',
  notStl: 'This is not an STL file. Export the model from your CAD program as STL (binary or text).',
  tooBig: 'This STL file is larger than 150 MB. Export it with less detail, then add it again.',
  removed: '3D model removed.',
  added: (tris) => `3D model added · ${tris.toLocaleString()} triangles`,
  reduced: (from, to) => `The model had ${from.toLocaleString()} triangles; it is shown with ${to.toLocaleString()} so phones stay smooth.`,
  info: (m) => `${m.name} · ${m.tris.toLocaleString()} triangles · ${fmtModelBytes(m.size)}`,
  upNames: { y: 'Y up', z: 'Z up', x: 'X up', '-y': 'Y down', '-z': 'Z down', '-x': 'X down' },
};
const MODEL_COLOR = [0.85, 0.85, 0.84]; // brand light grey (#D9D9D6)
const MODEL_MAX_TRIANGLES = 400000; // above this, detail is reduced when shown
const MODEL_UPS = ['y', 'z', 'x', '-y', '-z', '-x'];

function fmtModelBytes(n) { return n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} kB`; }

const Model3D = {
  cache: new Map(), // "key|up" -> prepared geometry

  /* STL → flat list of triangle corners (x, y, z, x, y, z, …). */
  parse(buf) {
    const dv = new DataView(buf);
    if (buf.byteLength >= 84) {
      const n = dv.getUint32(80, true);
      if (n > 0 && 84 + n * 50 === buf.byteLength) {
        const pos = new Float32Array(n * 9);
        for (let i = 0; i < n; i++) {
          const o = 84 + i * 50 + 12; // skip the stored normal
          for (let k = 0; k < 9; k++) pos[i * 9 + k] = dv.getFloat32(o + k * 4, true);
        }
        return pos;
      }
    }
    // text STL: "vertex x y z" lines
    const text = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 512)));
    if (!/^\s*solid/i.test(text)) throw new Error(MODEL_TEXT.notStl);
    const all = new TextDecoder().decode(buf);
    const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
    const out = [];
    let m;
    while ((m = re.exec(all))) out.push(+m[1], +m[2], +m[3]);
    if (out.length < 9) throw new Error(MODEL_TEXT.notStl);
    return new Float32Array(out.slice(0, out.length - (out.length % 9)));
  },

  /* Which axis points up: the shortest side of the model (a drone, a machine on a floor). */
  guessUp(pos) {
    const ext = this.extent(pos);
    const i = ext.size.indexOf(Math.min(...ext.size));
    return i === 1 ? 'y' : i === 2 ? 'z' : 'x';
  },
  extent(pos) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i += 3) for (let k = 0; k < 3; k++) { const v = pos[i + k]; if (v < min[k]) min[k] = v; if (v > max[k]) max[k] = v; }
    return { min, max, size: [max[0] - min[0], max[1] - min[1], max[2] - min[2]] };
  },

  /* Fewer triangles for very detailed models: points that fall in the same small grid cell are merged. */
  reduce(pos, maxTris) {
    const tris = pos.length / 9;
    if (tris <= maxTris) return pos;
    const ext = this.extent(pos);
    const big = Math.max(...ext.size) || 1;
    let cells = Math.round(Math.cbrt(maxTris) * 6);
    let out;
    for (let tries = 0; tries < 6; tries++) {
      const cs = big / cells;
      const snap = (v, k) => (Math.floor((v - ext.min[k]) / cs) + 0.5) * cs + ext.min[k];
      const keep = [];
      for (let i = 0; i < pos.length; i += 9) {
        const a = [snap(pos[i], 0), snap(pos[i + 1], 1), snap(pos[i + 2], 2)];
        const b = [snap(pos[i + 3], 0), snap(pos[i + 4], 1), snap(pos[i + 5], 2)];
        const c = [snap(pos[i + 6], 0), snap(pos[i + 7], 1), snap(pos[i + 8], 2)];
        const same = (p, q) => p[0] === q[0] && p[1] === q[1] && p[2] === q[2];
        if (same(a, b) || same(b, c) || same(a, c)) continue;
        keep.push(...a, ...b, ...c);
      }
      out = new Float32Array(keep);
      if (out.length / 9 <= maxTris) break;
      cells = Math.round(cells * 0.75);
    }
    return out;
  },

  /* Turn so "up" is +Y, stand it on y = 0, centre it, largest side = 1; face normals for the lighting. */
  prepare(raw, up) {
    const pos = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i += 3) {
      const x = raw[i], y = raw[i + 1], z = raw[i + 2];
      let p;
      switch (up) {
        case 'z': p = [x, z, -y]; break;
        case 'x': p = [-y, x, z]; break;
        case '-y': p = [x, -y, -z]; break;
        case '-z': p = [x, -z, y]; break;
        case '-x': p = [y, -x, z]; break;
        default: p = [x, y, z];
      }
      pos[i] = p[0]; pos[i + 1] = p[1]; pos[i + 2] = p[2];
    }
    const ext = this.extent(pos);
    const s = 1 / (Math.max(...ext.size) || 1);
    const cx = (ext.min[0] + ext.max[0]) / 2, cz = (ext.min[2] + ext.max[2]) / 2;
    for (let i = 0; i < pos.length; i += 3) {
      pos[i] = (pos[i] - cx) * s;
      pos[i + 1] = (pos[i + 1] - ext.min[1]) * s;
      pos[i + 2] = (pos[i + 2] - cz) * s;
    }
    const nrm = new Float32Array(pos.length);
    for (let i = 0; i < pos.length; i += 9) {
      const ux = pos[i + 3] - pos[i], uy = pos[i + 4] - pos[i + 1], uz = pos[i + 5] - pos[i + 2];
      const vx = pos[i + 6] - pos[i], vy = pos[i + 7] - pos[i + 1], vz = pos[i + 8] - pos[i + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (let k = 0; k < 3; k++) { nrm[i + k * 3] = nx; nrm[i + k * 3 + 1] = ny; nrm[i + k * 3 + 2] = nz; }
    }
    return { pos, nrm, count: pos.length / 3, size: ext.size.map((v) => v * s) };
  },

  /* The guide's model, ready to draw (read from storage once, then kept in memory). */
  async load(P) {
    const m = P && P.model;
    if (!m) return null;
    const ck = `${m.key}|${m.up}`;
    if (this.cache.has(ck)) return this.cache.get(ck);
    const blob = await Store.getBlob(m.key);
    if (!blob) return null;
    let raw = this.parse(await blob.arrayBuffer());
    raw = this.reduce(raw, MODEL_MAX_TRIANGLES);
    const geo = this.prepare(raw, m.up);
    for (const k of this.cache.keys()) if (k.startsWith(`${m.key}|`)) this.cache.delete(k);
    this.cache.set(ck, geo);
    return geo;
  },

  /* ----- drawing (shared by the preview and VR mode) ----- */
  program(gl) {
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER,
      'attribute vec3 p; attribute vec3 n; uniform mat4 mvp; uniform mat4 mdl; varying vec3 vn;' +
      'void main(){ vn = mat3(mdl[0].xyz, mdl[1].xyz, mdl[2].xyz) * n; gl_Position = mvp * vec4(p, 1.0); }'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER,
      'precision mediump float; varying vec3 vn; uniform vec3 col; uniform float a;' +
      'void main(){ vec3 N = normalize(vn); if (!gl_FrontFacing) N = -N;' +
      ' float key = max(dot(N, normalize(vec3(0.45, 0.8, 0.55))), 0.0);' +
      ' float fill = max(dot(N, normalize(vec3(-0.6, 0.2, 0.4))), 0.0);' +
      ' float hemi = 0.5 + 0.5 * N.y;' +
      ' vec3 c = col * (0.18 + 0.62 * key + 0.2 * fill + 0.18 * hemi) + vec3(0.91, 0.36, 0.07) * 0.10 * pow(1.0 - hemi, 2.0);' +
      ' gl_FragColor = vec4(c, a); }'));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return { p, loc: { p: gl.getAttribLocation(p, 'p'), n: gl.getAttribLocation(p, 'n'), mvp: gl.getUniformLocation(p, 'mvp'), mdl: gl.getUniformLocation(p, 'mdl'), col: gl.getUniformLocation(p, 'col'), a: gl.getUniformLocation(p, 'a') } };
  },
  upload(gl, geo) {
    const mk = (data) => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    return { pb: mk(geo.pos), nb: mk(geo.nrm), count: geo.count, size: geo.size };
  },
  draw(gl, prog, buf, mvp, mdl, alpha = 1) {
    gl.useProgram(prog.p);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.pb);
    gl.enableVertexAttribArray(prog.loc.p);
    gl.vertexAttribPointer(prog.loc.p, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf.nb);
    gl.enableVertexAttribArray(prog.loc.n);
    gl.vertexAttribPointer(prog.loc.n, 3, gl.FLOAT, false, 0, 0);
    gl.uniformMatrix4fv(prog.loc.mvp, false, mvp);
    gl.uniformMatrix4fv(prog.loc.mdl, false, mdl);
    gl.uniform3fv(prog.loc.col, MODEL_COLOR);
    gl.uniform1f(prog.loc.a, alpha);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, buf.count);
    gl.disable(gl.DEPTH_TEST);
    gl.disableVertexAttribArray(prog.loc.n);
  },
  /* Model matrix: scale to `size` metres, turn by yaw/tilt, stand at (x, y, z). */
  matrix(size, yaw, tilt, x, y, z, centreY = 0) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), ct = Math.cos(tilt), st = Math.sin(tilt);
    // R = Rx(tilt) · Ry(yaw), then scale, then lift so the model turns around its middle height
    const r = [cy, st * sy, -ct * sy, 0, 0, ct, st, 0, sy, -st * cy, ct * cy, 0];
    const m = new Float32Array(16);
    for (let i = 0; i < 12; i++) m[i] = r[i] * size;
    m[12] = x - m[4] * centreY; m[13] = y - m[5] * centreY; m[14] = z - m[6] * centreY; m[15] = 1;
    return m;
  },
};

/* ---------- preview in the editor (Guide info → 3D model) ---------- */
const ModelPanel = {
  view: null,
  async render() {
    const box = $('#model3d');
    if (!box || !E.P) return;
    this.close();
    const m = E.P.model;
    const input = h('input', { type: 'file', accept: '.stl', hidden: true, onChange: (e) => { const f = e.target.files && e.target.files[0]; e.target.value = ''; if (f) this.add(f); } });
    const pick = () => input.click();
    if (!m) {
      setKids(box,
        h('h3', { class: 'label' }, MODEL_TEXT.title),
        h('p', { class: 'hint' }, MODEL_TEXT.hint),
        h('button', { class: 'btn', type: 'button', onClick: pick }, icon('cube'), MODEL_TEXT.add),
        input);
      return;
    }
    const canvas = h('canvas', { class: 'model-canvas', 'aria-label': `${MODEL_TEXT.title}: ${m.name}` });
    setKids(box,
      h('h3', { class: 'label' }, MODEL_TEXT.title),
      h('div', { class: 'model-stage' }, canvas, h('span', { class: 'model-up' }, MODEL_TEXT.upNames[m.up] || '')),
      h('p', { class: 'hint' }, MODEL_TEXT.info(m)),
      h('div', { class: 'model-actions' },
        h('button', { class: 'btn small', type: 'button', onClick: () => this.turn() }, icon('turn'), MODEL_TEXT.turn),
        h('button', { class: 'btn small', type: 'button', onClick: pick }, icon('cube'), MODEL_TEXT.replace),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': MODEL_TEXT.remove, title: MODEL_TEXT.remove, onClick: () => this.remove() }, icon('trash'))),
      input);
    try {
      const geo = await Model3D.load(E.P);
      if (geo && E.P && E.P.model === m) this.view = new ModelPreview(canvas, geo);
    } catch (e) { toast(e.message || String(e), 'err', 5000); }
  },
  close() { if (this.view) { this.view.destroy(); this.view = null; } },

  async add(file) {
    if (!E.P) return;
    if (file.size > 150e6) { toast(MODEL_TEXT.tooBig, 'err', 6000); return; }
    toast(MODEL_TEXT.reading);
    let raw;
    try { raw = Model3D.parse(await file.arrayBuffer()); } catch (e) { toast(e.message === MODEL_TEXT.notStl ? e.message : MODEL_TEXT.notStl, 'err', 6000); return; }
    const tris = raw.length / 9;
    const old = E.P.model;
    const model = { key: `m:${uid('m')}`, name: file.name, size: file.size, tris, up: Model3D.guessUp(raw) };
    try { await Store.putBlob(model.key, file); } catch (e) { toast(storageErrorText(e), 'err', 6000); return; }
    E.P.model = model;
    if (old && old.key) Store.delBlobs([old.key]).catch(() => {});
    saveSoon();
    toast(tris > MODEL_MAX_TRIANGLES ? MODEL_TEXT.reduced(tris, MODEL_MAX_TRIANGLES) : MODEL_TEXT.added(tris), '', 4000);
    this.render();
  },
  turn() {
    const m = E.P && E.P.model;
    if (!m) return;
    m.up = MODEL_UPS[(MODEL_UPS.indexOf(m.up) + 1) % MODEL_UPS.length];
    saveSoon();
    this.render();
  },
  async remove() {
    const m = E.P && E.P.model;
    if (!m) return;
    delete E.P.model;
    Store.delBlobs([m.key]).catch(() => {});
    for (const k of Model3D.cache.keys()) if (k.startsWith(`${m.key}|`)) Model3D.cache.delete(k);
    saveSoon();
    toast(MODEL_TEXT.removed);
    this.render();
  },
};
function renderModelPanel() { ModelPanel.render(); }

/* A small turning preview with its own WebGL canvas; drag to turn it. Draws only while it is on screen. */
class ModelPreview {
  constructor(canvas, geo) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: false });
    if (!gl) throw new Error('WebGL is switched off on this device.');
    this.gl = gl;
    this.prog = Model3D.program(gl);
    this.buf = Model3D.upload(gl, geo);
    this.yaw = 0.6;
    this.tilt = 0.35;
    this.spin = true;
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, yaw: this.yaw, tilt: this.tilt }; this.spin = false; try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ } });
    canvas.addEventListener('pointermove', (e) => {
      if (!down) return;
      this.yaw = down.yaw + (e.clientX - down.x) * 0.01;
      this.tilt = clamp(down.tilt + (e.clientY - down.y) * 0.01, -1.2, 1.2);
    });
    const up = () => { down = null; };
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    const tick = (t) => {
      this.raf = requestAnimationFrame(tick);
      if (!canvas.isConnected || !canvas.offsetParent) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(canvas.clientWidth * dpr), hh = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; }
      if (this.spin) this.yaw += 0.006;
      gl.viewport(0, 0, w, hh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const s = this.buf.size;
      const proj = VRM.persp(35 * Math.PI / 180, w / hh, 0.05, 50);
      const fit = 0.8 / Math.tan(17.5 * Math.PI / 180) / Math.min(1, w / hh); // the whole model in view, also when it turns
      const mdl = Model3D.matrix(1, this.yaw, this.tilt, 0, 0, -fit, s[1] / 2);
      Model3D.draw(gl, this.prog, this.buf, VRM.mul(proj, mdl), mdl);
    };
    this.raf = requestAnimationFrame(tick);
  }
  destroy() {
    cancelAnimationFrame(this.raf);
    const ext = this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
  }
}
