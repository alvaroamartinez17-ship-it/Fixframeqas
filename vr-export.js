/* ============================================================================================================
   vr-export.js
   What it does:    Export → VR video (360°). Makes the normal guide video (title card, steps with their text,
                   pictures, safety, closing, logo) and shows it on a big screen in a 360° room: all steps on
                   the left, the current step's marked-up pictures on the right, the 3D model (if the guide has
                   one) on a turntable below the screen. The result is an MP4 with the 360° marker inside, ready
                   for YouTube (YouTube VR app, phone, browser) and VR headsets (e.g. Meta Quest TV, Skybox).
   Change here:     Texts in VR360_TEXT, distances and sizes in VR360_LAYOUT.
   Edit with care: change texts and values, not the structure.
   Technical note:  Vr360Sink sits between renderTimeline (video-render.js) and the MP4 writer: each finished
                   16:9 frame is drawn into the room, the room is rendered into a cube map (6 views) with WebGL,
                   and the cube map is unwrapped into one equirectangular frame (2:1). mp4-writer.js writes the
                   spherical metadata (Spherical Video V1 and V2) so players recognise the file as 360°.
   ============================================================================================================ */

const VR360_TEXT = {
  rendering: 'Rendering 360° video…',
  noEncoder: 'This device cannot make 360° videos (no video encoder for this size). Try Chrome or Edge on a laptop, or choose the lower quality.',
  hint: 'This is a 360° video: it looks stretched here. YouTube shows it as 360° after processing (watch it in the YouTube app, in the YouTube VR app, or drag in the browser). On a headset, copy it to the device and open it in a VR video player; the “_360” in the file name tells most players what it is.',
};

const VR360_LAYOUT = {
  screenDeg: 100, // how wide the video screen is, in degrees of the 360° view
  screenDist: 2.2, // metres to the screen
  screenY: 0.15,
  sideYaw: 80, // steps on the left, pictures on the right, degrees from the front
  sideDist: 2.0,
  modelDist: 1.15, // the 3D model on its turntable, in front of you below the screen
  modelFloor: -0.95,
  modelSize: 0.6,
  cubeFace: 1024, // pixels per cube side (1024 is enough for a 4096-wide picture)
};

/* The encoder settings for large frames: 4K needs H.264 level 5.1 or 5.2. */
async function vr360Encoder(W, H, fps, bitrate) {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') return null;
  for (const codec of ['avc1.640034', 'avc1.640033', 'avc1.4d0034', 'avc1.4d0033', 'avc1.640032', 'avc1.4d0032', 'avc1.42e033']) {
    const cfg = { codec, width: W, height: H, bitrate, framerate: fps, avc: { format: 'avc' } };
    try {
      const r = await VideoEncoder.isConfigSupported(cfg);
      if (r && r.supported) return Object.assign({}, cfg, r.config || {});
    } catch (e) { /* try the next one */ }
  }
  return null;
}

/* Export → VR video (360°): called from export-screen.js. Returns the finished MP4. */
async function exportVr360({ o, segOpts, watermark, signal, onProgress, onStatus }) {
  const P = E.P;
  const eqW = +o.res;
  const eqH = eqW / 2;
  const fps = +o.fps;
  const { segs, total, nSteps } = buildSegments(P, segOpts, E.urls);
  const cfg = await vr360Encoder(eqW, eqH, fps, Math.round(eqW * eqH * fps * 0.07));
  if (!cfg) throw new Error(VR360_TEXT.noEncoder);
  const inner = new Mp4Sink(cfg);
  inner.spherical = true; // mp4-writer.js writes the 360° marker
  const sink = new Vr360Sink(inner, { eqW, segs, P, withModel: o.model !== false });
  let blob = await renderTimeline({
    P, segs, total, nSteps, W: 1920, H: 1080, fps, sink,
    opts: { captions: o.captions, watermark, fast: o.fast !== false },
    onProgress, signal,
  });
  if (o.sound) {
    try {
      blob = await addSoundToVideo(blob, soundPlan(segs, total), onStatus, signal);
    } catch (e) {
      if (e && e.name === 'AbortError') throw e;
      console.error(e);
      toast(`The video is ready, but without sound: ${(e && e.message) || e}.`, 'err', 9000);
    }
  }
  return blob;
}

class Vr360Sink {
  constructor(inner, { eqW, segs, P, withModel }) {
    this.inner = inner;
    this.eqW = eqW;
    this.segs = segs;
    this.P = P;
    this.withModel = withModel;
    this.si = 0;
    this.stepKey = null;
  }
  async init(W, H, fps) {
    this.r = new Vr360Renderer(this.eqW, W / H);
    if (this.withModel && this.P.model && typeof Model3D !== 'undefined') {
      try { const geo = await Model3D.load(this.P); if (geo) this.r.setModel(geo); } catch (e) { /* video without the model */ }
    }
    await this.inner.init(this.eqW, this.eqW / 2, fps);
  }
  segAt(T) {
    while (this.si < this.segs.length - 1 && T >= this.segs[this.si].t1 - 1e-9) this.si++;
    return this.segs[this.si];
  }
  async addFrame(canvas, T, d, key) {
    const seg = this.segAt(T);
    const idx = seg && (seg.kind === 'clip' || seg.kind === 'pic') ? seg.index : -1;
    const k = `${idx}`;
    if (k !== this.stepKey) {
      this.stepKey = k;
      const steps = usableSteps(this.P).map((x) => x.s);
      await this.r.setStep(steps, idx);
    }
    this.r.frame(canvas, T);
    await this.inner.addFrame(this.r.canvas, T, d, key);
  }
  async finish() {
    try { return await this.inner.finish(); } finally { this.r.dispose(); }
  }
  abort() {
    if (this.inner.abort) this.inner.abort();
    if (this.r) this.r.dispose();
  }
}

class Vr360Renderer {
  constructor(eqW, aspect) {
    const L = VR360_LAYOUT;
    this.W = eqW;
    this.H = eqW / 2;
    this.canvas = makeCanvas(this.W, this.H);
    const gl = this.canvas.getContext('webgl', { alpha: false, antialias: false, depth: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is switched off on this device.');
    this.gl = gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = (vs, fs) => {
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    };
    // textured cards and the room
    this.tp = prog('attribute vec3 p; attribute vec2 uv; uniform mat4 m; varying vec2 v; void main(){ v = uv; gl_Position = m * vec4(p, 1.0); }',
      'precision mediump float; varying vec2 v; uniform sampler2D t; uniform float a; void main(){ vec4 c = texture2D(t, v); gl_FragColor = vec4(c.rgb, c.a * a); }');
    this.tl = { p: gl.getAttribLocation(this.tp, 'p'), uv: gl.getAttribLocation(this.tp, 'uv'), m: gl.getUniformLocation(this.tp, 'm'), a: gl.getUniformLocation(this.tp, 'a') };
    // unwrap the cube map into the 2:1 picture (centre = straight ahead)
    this.ep = prog('attribute vec2 q; void main(){ gl_Position = vec4(q, 0.0, 1.0); }',
      'precision highp float; uniform samplerCube c; uniform vec2 res; void main(){' +
      ' vec2 uv = gl_FragCoord.xy / res; float lon = (uv.x - 0.5) * 6.2831853; float lat = (uv.y - 0.5) * 3.1415927;' +
      ' vec3 d = vec3(cos(lat) * sin(lon), sin(lat), -cos(lat) * cos(lon)); gl_FragColor = vec4(textureCube(c, d).rgb, 1.0); }');
    this.el = { q: gl.getAttribLocation(this.ep, 'q'), c: gl.getUniformLocation(this.ep, 'c'), res: gl.getUniformLocation(this.ep, 'res') };
    this.tri = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tri);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    // cube map with one framebuffer per side, sharing a depth buffer (for the 3D model)
    const F = L.cubeFace;
    this.F = F;
    this.cube = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cube);
    for (let i = 0; i < 6; i++) gl.texImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, 0, gl.RGBA, F, F, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const depth = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, F, F);
    this.fbos = [];
    for (let i = 0; i < 6; i++) {
      const fb = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, this.cube, 0);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('This device cannot render 360° pictures.');
      this.fbos.push(fb);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // the six views, in the order of the cube sides (+X, -X, +Y, -Y, +Z, -Z)
    const look = [[[1, 0, 0], [0, -1, 0]], [[-1, 0, 0], [0, -1, 0]], [[0, 1, 0], [0, 0, 1]], [[0, -1, 0], [0, 0, -1]], [[0, 0, 1], [0, -1, 0]], [[0, 0, -1], [0, -1, 0]]];
    const proj = VRM.persp(Math.PI / 2, 1, 0.05, 100);
    this.views = look.map(([f, up]) => VRM.mul(proj, vr360LookAt(f, up)));

    // the room
    this.tex = { room: this.newTex(), frame: this.newTex(), list: this.newTex(), disc: this.newTex() };
    this.upload(this.tex.room, VR.roomCanvas());
    this.upload(this.tex.disc, VR.discCanvas());
    this.room = this.sphere(14);
    const D = L.screenDist;
    const hw = D * Math.tan((L.screenDeg / 2) * VR_DEG);
    const hh = hw / aspect;
    this.screen = this.quad([0, L.screenY, -D], [1, 0, 0], [0, 1, 0], hw, hh);
    this.listMesh = this.card(-L.sideYaw, L.screenY, L.sideDist, 0.75, 0.75 * (860 / 640));
    this.disc = this.quad([0, 0, 0], [1, 0, 0], [0, 0, -1], 1, 1);
    this.pics = [];
    this.model = null;
  }

  newTex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    return t;
  }
  upload(t, src) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  }
  mesh(pos, uv, idx) {
    const gl = this.gl;
    const mk = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    return { pb: mk(gl.ARRAY_BUFFER, new Float32Array(pos)), ub: mk(gl.ARRAY_BUFFER, new Float32Array(uv)), ib: mk(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx)), n: idx.length };
  }
  sphere(R) {
    const pos = [], uv = [], idx = [], LO = 48, LA = 24;
    for (let j = 0; j <= LA; j++) {
      const v = j / LA, lat = (0.5 - v) * Math.PI;
      for (let i = 0; i <= LO; i++) {
        const u = i / LO, lon = (u - 0.5) * 2 * Math.PI;
        pos.push(R * Math.cos(lat) * Math.sin(lon), R * Math.sin(lat), -R * Math.cos(lat) * Math.cos(lon));
        uv.push(u, v);
      }
    }
    for (let j = 0; j < LA; j++) for (let i = 0; i < LO; i++) { const a = j * (LO + 1) + i, b = a + LO + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    return this.mesh(pos, uv, idx);
  }
  quad(c, r, u, hw, hh) {
    const P = (sx, sy) => [c[0] + r[0] * hw * sx + u[0] * hh * sy, c[1] + r[1] * hw * sx + u[1] * hh * sy, c[2] + r[2] * hw * sx + u[2] * hh * sy];
    return this.mesh([...P(-1, 1), ...P(1, 1), ...P(1, -1), ...P(-1, -1)], [0, 0, 1, 0, 1, 1, 0, 1], [0, 1, 2, 0, 2, 3]);
  }
  card(yawDeg, y, dist, hw, hh) {
    const a = yawDeg * VR_DEG;
    const c = [Math.sin(a) * dist, y, -Math.cos(a) * dist];
    const d = VRM.norm([c[0], 0, c[2]]);
    return this.quad(c, VRM.norm(VRM.cross(d, [0, 1, 0])), [0, 1, 0], hw, hh);
  }

  setModel(geo) {
    this.modelProg = Model3D.program(this.gl);
    this.model = Model3D.upload(this.gl, geo);
  }

  /* The step list (current step highlighted) and the current step's pictures. */
  async setStep(steps, idx) {
    const gl = this.gl;
    this.upload(this.tex.list, VR.listCanvas(steps, idx));
    for (const p of this.pics) gl.deleteTexture(p.tex);
    this.pics = [];
    if (idx < 0) return;
    const L = VR360_LAYOUT;
    const cards = [];
    for (const pic of steps[idx].pictures.slice(0, 3)) {
      try { const c = await VR.pictureCanvas(pic); if (c) cards.push(c); } catch (e) { /* skipped */ }
    }
    const totalH = 2.0;
    const gap = 0.1;
    const each = cards.length ? (totalH - gap * (cards.length - 1)) / cards.length : 0;
    let top = L.screenY + totalH / 2;
    for (const c of cards) {
      let hh = each / 2;
      let hw = hh * (c.width / c.height);
      if (hw > 0.9) { hw = 0.9; hh = hw * (c.height / c.width); }
      const t = this.newTex();
      this.upload(t, c);
      freeCanvas(c);
      this.pics.push({ tex: t, mesh: this.card(L.sideYaw, top - hh, L.sideDist, hw, hh) });
      top -= hh * 2 + gap;
    }
  }

  draw(mesh, tex, m, alpha = 1) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pb);
    gl.enableVertexAttribArray(this.tl.p);
    gl.vertexAttribPointer(this.tl.p, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.ub);
    gl.enableVertexAttribArray(this.tl.uv);
    gl.vertexAttribPointer(this.tl.uv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.ib);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniformMatrix4fv(this.tl.m, false, m);
    gl.uniform1f(this.tl.a, alpha);
    gl.drawElements(gl.TRIANGLES, mesh.n, gl.UNSIGNED_SHORT, 0);
  }

  /* One 360° frame: the 6 cube sides, then the unwrap into the 2:1 picture. */
  frame(src, T) {
    const gl = this.gl;
    const L = VR360_LAYOUT;
    this.upload(this.tex.frame, src);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    let modelM = null;
    let discM = null;
    if (this.model) {
      const s = L.modelSize;
      const size = this.model.size;
      const yaw = T * 0.5;
      modelM = Model3D.matrix(s, yaw, 0, 0, L.modelFloor + (s * size[1]) / 2, -L.modelDist, size[1] / 2);
      const r = s * Math.max(size[0], size[2]) * 0.62;
      discM = new Float32Array([r, 0, 0, 0, 0, 1, 0, 0, 0, 0, r, 0, 0, L.modelFloor - 0.005, -L.modelDist, 1]);
    }
    for (let i = 0; i < 6; i++) {
      const vp = this.views[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbos[i]);
      gl.viewport(0, 0, this.F, this.F);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.disable(gl.DEPTH_TEST);
      gl.useProgram(this.tp);
      this.draw(this.room, this.tex.room, vp);
      this.draw(this.screen, this.tex.frame, vp);
      this.draw(this.listMesh, this.tex.list, vp);
      for (const p of this.pics) this.draw(p.mesh, p.tex, vp);
      if (this.model) {
        this.draw(this.disc, this.tex.disc, VRM.mul(vp, discM));
        Model3D.draw(gl, this.modelProg, this.model, VRM.mul(vp, modelM), modelM);
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.W, this.H);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(this.ep);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.tri);
    gl.enableVertexAttribArray(this.el.q);
    gl.vertexAttribPointer(this.el.q, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.cube);
    gl.uniform1i(this.el.c, 0);
    gl.uniform2f(this.el.res, this.W, this.H);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(this.el.q);
  }

  dispose() {
    if (!this.gl) return;
    const ext = this.gl.getExtension('WEBGL_lose_context');
    if (ext) ext.loseContext();
    this.gl = null;
    freeCanvas(this.canvas);
  }
}

/* View matrix for a camera at the origin looking along f with the given up direction. */
function vr360LookAt(f, up) {
  f = VRM.norm(f);
  const s = VRM.norm(VRM.cross(f, up));
  const u = VRM.cross(s, f);
  return new Float32Array([s[0], u[0], -f[0], 0, s[1], u[1], -f[1], 0, s[2], u[2], -f[2], 0, 0, 0, 0, 1]);
}
