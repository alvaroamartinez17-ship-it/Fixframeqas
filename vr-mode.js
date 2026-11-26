/* ============================================================================================================
   vr-mode.js
   What it does:    VR mode. The VR button on the player opens a virtual room: the guide video plays on a big
                   screen, the current step (number, title, instructions, caution) is shown below it, all steps
                   on the left, and the step's marked-up pictures on the right. Three ways to watch:
                   Look around (move the phone or drag), VR viewer (phone in a Cardboard-style headset, tap for
                   the next step) and Headset (WebXR, e.g. Meta Quest browser: trigger = next, grip = back).
   Change here:     Texts in VR_TEXT, sizes and distances in VR_LAYOUT.
   Edit with care: change texts and values, not the structure.
   Technical note:  Plain WebGL 1, no libraries. Uses the editor's own <video id="vid"> as the picture source
                   and the editor's Play object for playback, so steps, speeds, several videos and turned
                   videos work exactly as in the player. Nothing is loaded from or sent to the network.
   ============================================================================================================ */

const VR_TEXT = {
  button: 'VR',
  buttonLabel: 'Watch this guide in VR',
  look: 'Look around',
  viewer: 'VR viewer',
  headset: 'Headset',
  exit: 'Leave VR',
  back: 'Previous step',
  next: 'Next step',
  play: 'Play',
  pause: 'Pause',
  hintLook: 'Move your phone or drag to look around. The steps are on the left, the pictures on the right.',
  hintViewer: 'Put the phone in a VR viewer. Tap the screen for the next step.',
  hintHeadset: 'Trigger: next step. Grip: previous step.',
  rotate: 'Turn the phone sideways for the VR viewer',
  noWebgl: 'This device cannot show VR (WebGL is switched off).',
  noSteps: 'Add a step first, then watch the guide in VR.',
  stepOf: (i, n) => `Step ${i} of ${n}`,
  steps: 'Steps',
  done: 'End of the guide',
  caution: 'Caution',
  model: '3D model',
  modelLabel: 'Show the 3D model up close',
  hintModel: 'Drag to turn the model. Tap 3D model again to go back.',
  camera: 'Camera',
  cameraLabel: 'Show the back camera inside VR',
  hintCamera: 'The camera picture is below the screen: look down to see your hands.',
  cameraDenied: 'Fixframe may not use the camera. Allow camera access for this site in the browser settings, then try again.',
  cameraMissing: 'No camera found on this device.',
  cameraFailed: 'The camera did not start',
};

const VR_LAYOUT = {
  screenDist: 2.6, // metres from the viewer to the video screen
  screenMaxW: 2.5, // widest the screen gets (landscape videos)
  screenMaxH: 1.45, // tallest the screen gets (portrait videos)
  screenY: 0.28, // height of the screen centre above eye level
  sideYaw: 42, // degrees left/right where the step list and the pictures hang
  sideDist: 2.3,
  modelYaw: 31, // where the turntable with the 3D model stands (degrees right of the screen)
  modelDist: 1.45,
  modelSize: 0.55, // largest side of the model on the turntable, metres
  modelFloor: -0.8, // top of the turntable, below eye level
  camDist: 1.3, // the live camera screen: low in front of you, like looking down at your hands
  camX: -0.15, // a little to the left, clear of the 3D model's turntable
  camY: -1.0,
  camWidth: 1.0, // metres
};

/* ---------- small math (column-major 4×4 matrices, quaternions [x, y, z, w]) ---------- */
const VRM = {
  persp(fovy, aspect, n, f) {
    const t = 1 / Math.tan(fovy / 2);
    const nf = 1 / (n - f);
    return new Float32Array([t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) * nf, -1, 0, 0, 2 * f * n * nf, 0]);
  },
  mul(a, b) {
    const o = new Float32Array(16);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k];
      o[i * 4 + j] = s;
    }
    return o;
  },
  fromQuat([x, y, z, w]) {
    const x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = w * x2, wy = w * y2, wz = w * z2;
    return new Float32Array([1 - (yy + zz), xy + wz, xz - wy, 0, xy - wz, 1 - (xx + zz), yz + wx, 0, xz + wy, yz - wx, 1 - (xx + yy), 0, 0, 0, 0, 1]);
  },
  inv3(m) { return new Float32Array([m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, 0, 0, 0, 1]); },
  move(x, y, z) { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]); },
  qmul(a, b) {
    return [a[0] * b[3] + a[3] * b[0] + a[1] * b[2] - a[2] * b[1], a[1] * b[3] + a[3] * b[1] + a[2] * b[0] - a[0] * b[2],
      a[2] * b[3] + a[3] * b[2] + a[0] * b[1] - a[1] * b[0], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
  },
  qaxis([x, y, z], a) { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; },
  qeulerYXZ(x, y, z) {
    const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2), s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
    return [s1 * c2 * c3 + c1 * s2 * s3, c1 * s2 * c3 - s1 * c2 * s3, c1 * c2 * s3 - s1 * s2 * c3, c1 * c2 * c3 + s1 * s2 * s3];
  },
  qrot(q, v) { const m = VRM.fromQuat(q); return [m[0] * v[0] + m[4] * v[1] + m[8] * v[2], m[1] * v[0] + m[5] * v[1] + m[9] * v[2], m[2] * v[0] + m[6] * v[1] + m[10] * v[2]]; },
  norm(v) { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; },
  cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; },
};
const VR_DEG = Math.PI / 180;

/* ---------- the VR mode ---------- */
const VR = {
  open: false,
  mode: 'look',
  yaw: 0,
  pitch: 0,
  fov: 75,
  gyro: null,
  yawOffset: 0,
  stereo: false,
  stepId: null,
  panelTick: 0,

  /* Called from the VR button. Must run inside the tap (motion permission on iPhone, fullscreen). */
  start() {
    if (this.open || !E.P) return;
    const steps = E.P.steps.filter((s) => s.end - s.start > 0.05);
    if (!steps.length) { toast(VR_TEXT.noSteps); return; }
    const motion = this.askMotion();
    this.buildLayer();
    try { this.initGL(); } catch (e) { this.close(); toast(VR_TEXT.noWebgl, 'err', 5000); return; }
    this.open = true;
    document.documentElement.classList.add('vr-on');
    try { const r = this.layer.requestFullscreen || this.layer.webkitRequestFullscreen; if (r) { const p = r.call(this.layer, { navigationUI: 'hide' }); if (p && p.catch) p.catch(() => {}); } } catch (e) { /* iPhone */ }
    // play from the selected step to the end
    const sel = selStep();
    const from = sel ? steps.findIndex((s) => s.id === sel.id) : 0;
    this.playFrom(Math.max(0, from));
    this.setMode('look');
    this.loop();
    if (typeof XFont !== 'undefined') { if (!XFont.ready) XFont.load(); XFont.ensure().then(() => { this.stepId = null; }).catch(() => {}); }
    motion.then((ok) => {
      if (!this.open) return;
      if (ok && matchMedia('(pointer: coarse)').matches) this.enableGyro();
    });
    this.checkXR();
  },

  close() {
    if (this.xr) { try { this.xr.end(); } catch (e) { /* ended */ } }
    this.open = false;
    cancelAnimationFrame(this.raf);
    this.disableGyro();
    this.stopCamera();
    if (this.layer) this.layer.remove();
    this.layer = null;
    document.documentElement.classList.remove('vr-on');
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (e) { /* not supported */ }
    if (this.ro) this.ro.disconnect();
    if (this.gl) { const ext = this.gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
    this.gl = null;
    window.removeEventListener('keydown', this.onKey);
    Play.stop();
    if (this.stepId) selectStep(this.stepId, false, true);
  },

  /* ----- playback, using the editor's own player ----- */
  steps() { return E.P.steps.filter((s) => s.end - s.start > 0.05); },
  current() {
    const list = this.steps();
    if (Play.ranges && Play.ranges[Play.i]) return list.find((s) => s.id === Play.ranges[Play.i].id) || null;
    const t = E.t;
    return list.find((s) => s.src === E.src && t >= s.start - 0.01 && t < s.end - 0.01) || list.find((s) => s.id === this.stepId) || list[0];
  },
  playFrom(i) {
    const list = this.steps();
    i = clamp(i, 0, list.length - 1);
    Play.start(list.slice(i).map(playRange));
  },
  step(dir) {
    const list = this.steps();
    const cur = this.current();
    const i = Math.max(0, list.indexOf(cur));
    if (dir > 0 && i === list.length - 1) { this.playFrom(0); return; }
    this.playFrom(i + dir);
  },
  togglePlay() {
    if (!vid().paused || Play.hold) { Play.stop(); return; }
    const list = this.steps();
    const cur = this.current();
    const i = Math.max(0, list.indexOf(cur));
    const atEnd = cur && E.t >= cur.end - 0.05;
    if (atEnd && i === list.length - 1) { this.playFrom(0); return; }
    const ranges = list.slice(i).map(playRange);
    if (!atEnd && cur && E.src === cur.src && E.t > cur.start) ranges[0].start = E.t; // continue where it stopped
    Play.start(ranges);
  },

  /* ----- overlay with the buttons ----- */
  buildLayer() {
    const btn = (cls, label, ic, onClick, text) => h('button', { type: 'button', class: cls, 'aria-label': label, onClick }, ic ? icon(ic) : null, text || null);
    this.canvas = h('canvas', { class: 'vr-canvas' });
    this.hint = h('p', { class: 'vr-hint' });
    this.hint.hidden = true;
    this.title = h('span', { class: 'vr-title' });
    this.modeBtns = {
      look: btn('vr-chip', VR_TEXT.look, null, () => this.setMode('look'), VR_TEXT.look),
      viewer: btn('vr-chip', VR_TEXT.viewer, null, () => this.setMode('viewer'), VR_TEXT.viewer),
      headset: btn('vr-chip', VR_TEXT.headset, null, () => this.enterXR(), VR_TEXT.headset),
    };
    this.modeBtns.headset.hidden = true;
    this.modelBtn = btn('vr-chip vr-model', VR_TEXT.modelLabel, 'cube', () => this.toggleFocus(), VR_TEXT.model);
    this.modelBtn.hidden = true;
    this.modelBtn.setAttribute('aria-pressed', 'false');
    this.camBtn = btn('vr-chip vr-cam', VR_TEXT.cameraLabel, 'camera', () => this.toggleCamera(), VR_TEXT.camera);
    this.camBtn.setAttribute('aria-pressed', 'false');
    this.camBtn.hidden = !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    this.playBtn = btn('vr-round vr-play', VR_TEXT.pause, 'pause', () => this.togglePlay());
    this.layer = h('div', { class: 'vr-layer', role: 'dialog', 'aria-label': 'VR' },
      this.canvas,
      h('div', { class: 'vr-top' },
        btn('vr-round', VR_TEXT.exit, 'x', () => this.close()),
        this.title,
        h('div', { class: 'vr-modes', role: 'group' }, this.camBtn, this.modelBtn, this.modeBtns.look, this.modeBtns.viewer, this.modeBtns.headset)),
      h('div', { class: 'vr-bottom' },
        btn('vr-round', VR_TEXT.back, 'prevf', () => this.step(-1)),
        this.playBtn,
        btn('vr-round', VR_TEXT.next, 'nextf', () => this.step(1))),
      this.hint,
      h('div', { class: 'vr-rotate' }, VR_TEXT.rotate));
    document.body.append(this.layer);
    this.onKey = (e) => {
      if (e.key === 'Escape') this.close();
      else if (e.key === 'ArrowRight') this.step(1);
      else if (e.key === 'ArrowLeft') this.step(-1);
      else if (e.key === ' ') { e.preventDefault(); this.togglePlay(); }
    };
    window.addEventListener('keydown', this.onKey);
    this.bindPointer();
  },

  showHint(text, ms = 4000) {
    this.hint.textContent = text;
    this.hint.hidden = false;
    this.hint.classList.remove('gone');
    clearTimeout(this.hintT);
    this.hintT = setTimeout(() => this.hint && this.hint.classList.add('gone'), ms);
  },

  setMode(mode) {
    this.mode = mode;
    this.stereo = mode === 'viewer';
    this.layer.classList.toggle('stereo', this.stereo);
    Object.entries(this.modeBtns).forEach(([k, b]) => b.setAttribute('aria-pressed', String(k === mode)));
    if (this.stereo) {
      try { const p = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape'); if (p && p.catch) p.catch(() => {}); } catch (e) { /* not supported */ }
      this.showHint(VR_TEXT.hintViewer, 5000);
    } else {
      try { screen.orientation && screen.orientation.unlock && screen.orientation.unlock(); } catch (e) { /* not supported */ }
      this.showHint(VR_TEXT.hintLook, 4500);
    }
  },

  bindPointer() {
    const c = this.canvas;
    let down = null;
    c.addEventListener('pointerdown', (e) => {
      down = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch, off: this.yawOffset, moved: false, my: this.modelYaw, mt: this.modelTilt };
      try { c.setPointerCapture(e.pointerId); } catch (err) { /* old browser */ }
    });
    c.addEventListener('pointermove', (e) => {
      if (!down) return;
      const dx = e.clientX - down.x;
      const dy = e.clientY - down.y;
      if (Math.hypot(dx, dy) > 6) down.moved = true;
      if (!down.moved) return;
      const k = (this.fovNow || this.fov) / c.clientHeight;
      if (this.focus) {
        this.modelYaw = down.my + dx * 0.012;
        this.modelTilt = clamp(down.mt + dy * 0.012, -1.3, 1.3);
        return;
      }
      if (this.gyro) this.yawOffset = down.off + dx * k * VR_DEG;
      else {
        this.yaw = down.yaw - dx * k * VR_DEG;
        this.pitch = clamp(down.pitch + dy * k * VR_DEG, -80 * VR_DEG, 80 * VR_DEG);
      }
    });
    c.addEventListener('pointerup', () => {
      if (down && !down.moved && this.stereo && !this.focus) this.step(1); // the one button of a Cardboard viewer taps the screen
      down = null;
    });
    c.addEventListener('pointercancel', () => { down = null; });
  },

  /* ----- motion sensors ----- */
  askMotion() {
    const D = window.DeviceOrientationEvent;
    if (D && typeof D.requestPermission === 'function') return D.requestPermission().then((r) => r === 'granted').catch(() => false);
    return Promise.resolve(!!D);
  },
  enableGyro() {
    if (this.onOrient) return;
    this.onOrient = (e) => {
      if (e.alpha === null && e.beta === null) return;
      const o = ((screen.orientation && screen.orientation.angle) || window.orientation || 0) * VR_DEG;
      let q = VRM.qeulerYXZ((e.beta || 0) * VR_DEG, (e.alpha || 0) * VR_DEG, -(e.gamma || 0) * VR_DEG);
      q = VRM.qmul(q, [-Math.SQRT1_2, 0, 0, Math.SQRT1_2]);
      q = VRM.qmul(q, VRM.qaxis([0, 0, 1], -o));
      const first = !this.gyro;
      this.gyro = q;
      if (first) {
        // keep the screen in front, whichever way the phone points now
        const f = VRM.qrot(q, [0, 0, -1]);
        this.yawOffset = Math.atan2(f[0], -f[2]) - this.yaw;
      }
    };
    window.addEventListener('deviceorientation', this.onOrient);
  },
  disableGyro() {
    if (this.onOrient) window.removeEventListener('deviceorientation', this.onOrient);
    this.onOrient = null;
    this.gyro = null;
  },
  orientation() {
    if (this.gyro) return VRM.qmul(VRM.qaxis([0, 1, 0], this.yawOffset), this.gyro);
    return VRM.qmul(VRM.qaxis([0, 1, 0], -this.yaw), VRM.qaxis([1, 0, 0], this.pitch));
  },

  /* ----- headsets (WebXR) ----- */
  async checkXR() {
    try {
      if (navigator.xr && (await navigator.xr.isSessionSupported('immersive-vr')) && this.open) this.modeBtns.headset.hidden = false;
    } catch (e) { /* no WebXR */ }
  },
  async enterXR() {
    const gl = this.gl;
    try {
      const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] });
      if (gl.makeXRCompatible) await gl.makeXRCompatible();
      const layer = new XRWebGLLayer(s, gl);
      s.updateRenderState({ baseLayer: layer });
      const ref = await s.requestReferenceSpace('local');
      this.xr = s;
      s.addEventListener('select', () => this.step(1));
      s.addEventListener('squeeze', () => this.step(-1));
      s.addEventListener('end', () => { this.xr = null; if (this.open) this.loop(); });
      this.showHint(VR_TEXT.hintHeadset);
      const frame = (t, f) => {
        if (!this.xr) return;
        s.requestAnimationFrame(frame);
        const pose = f.getViewerPose(ref);
        if (!pose) return;
        gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
        this.update();
        gl.clearColor(0, 0, 0, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        for (const view of pose.views) {
          const vp = layer.getViewport(view);
          gl.viewport(vp.x, vp.y, vp.width, vp.height);
          this.draw(VRM.mul(view.projectionMatrix, view.transform.inverse.matrix));
        }
      };
      cancelAnimationFrame(this.raf);
      s.requestAnimationFrame(frame);
    } catch (e) { toast(`Headset mode did not start: ${e.message || e}`, 'err', 5000); }
  },

  /* ----- WebGL ----- */
  initGL() {
    const gl = this.canvas.getContext('webgl', { antialias: true, alpha: false, xrCompatible: true });
    if (!gl) throw new Error('no webgl');
    this.gl = gl;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec3 p; attribute vec2 uv; uniform mat4 m; varying vec2 v; void main(){ v = uv; gl_Position = m * vec4(p, 1.0); }'));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 v; uniform sampler2D t; uniform float a; void main(){ vec4 c = texture2D(t, v); gl_FragColor = vec4(c.rgb, c.a * a); }'));
    gl.linkProgram(p);
    this.prog = p;
    this.loc = { p: gl.getAttribLocation(p, 'p'), uv: gl.getAttribLocation(p, 'uv'), m: gl.getUniformLocation(p, 'm'), a: gl.getUniformLocation(p, 'a') };
    this.tex = { video: this.newTex(), room: this.newTex(), step: this.newTex(), list: this.newTex() };
    this.upload(this.tex.room, this.roomCanvas());
    this.room = this.sphere(14);
    this.pics = [];
    this.screenKey = '';
    this.stepId = null;
    this.focus = false;
    this.modelBuf = null;
    this.modelYaw = 0;
    this.modelTilt = 0.25;
    this.focusAmt = 0;
    if (typeof Model3D !== 'undefined' && E.P.model) {
      try {
        this.modelProg = Model3D.program(gl);
        this.tex.disc = this.newTex();
        this.upload(this.tex.disc, this.discCanvas());
        Model3D.load(E.P).then((geo) => {
          if (!geo || this.gl !== gl) return;
          this.modelBuf = Model3D.upload(gl, geo);
          this.modelBtn.hidden = false;
        }).catch(() => {});
      } catch (e) { /* no model in VR on this device */ }
    }
    this.resize();
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(this.canvas);
  },
  newTex() {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  },
  upload(t, src) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  },
  mesh(pos, uv, idx) {
    const gl = this.gl;
    const mk = (target, data) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
    return { pb: mk(gl.ARRAY_BUFFER, new Float32Array(pos)), ub: mk(gl.ARRAY_BUFFER, new Float32Array(uv)), ib: mk(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(idx)), n: idx.length };
  },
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
  },
  /* A flat card: centre c, right vector r, up vector u, half sizes; turn = quarter turns of the picture. */
  quad(c, r, u, hw, hh, turn = 0) {
    const P = (sx, sy) => [c[0] + r[0] * hw * sx + u[0] * hh * sy, c[1] + r[1] * hw * sx + u[1] * hh * sy, c[2] + r[2] * hw * sx + u[2] * hh * sy];
    const corners = [[0, 0], [1, 0], [1, 1], [0, 1]]; // top-left, top-right, bottom-right, bottom-left as shown
    const src = ([x, y]) => (turn === 1 ? [y, 1 - x] : turn === 2 ? [1 - x, 1 - y] : turn === 3 ? [1 - y, x] : [x, y]);
    return this.mesh([...P(-1, 1), ...P(1, 1), ...P(1, -1), ...P(-1, -1)], corners.map(src).flat(), [0, 1, 2, 0, 2, 3]);
  },
  /* A card hanging at yaw (degrees), facing the viewer. */
  sideCard(yawDeg, y, dist, hw, hh) {
    const a = yawDeg * VR_DEG;
    const c = [Math.sin(a) * dist, y, -Math.cos(a) * dist];
    const d = VRM.norm([c[0], 0, c[2]]);
    const r = VRM.norm(VRM.cross(d, [0, 1, 0]));
    return this.quad(c, r, [0, 1, 0], hw, hh);
  },
  resize() {
    if (!this.canvas) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(this.canvas.clientWidth * dpr), hh = Math.round(this.canvas.clientHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== hh) { this.canvas.width = w; this.canvas.height = hh; }
  },

  /* ----- what is drawn: the room, the screen, the panels ----- */
  roomCanvas() {
    const c = makeCanvas(2048, 1024);
    const g = c.getContext('2d');
    const sky = g.createLinearGradient(0, 0, 0, 1024);
    sky.addColorStop(0, '#060505');
    sky.addColorStop(0.46, '#1d1916');
    sky.addColorStop(0.5, '#2a241f');
    sky.addColorStop(0.52, '#171310');
    sky.addColorStop(1, '#050404');
    g.fillStyle = sky;
    g.fillRect(0, 0, 2048, 1024);
    // floor grid: the cutting-mat look of the app
    g.strokeStyle = 'rgba(255, 225, 205, 0.07)';
    g.lineWidth = 2;
    for (let x = 0; x <= 2048; x += 64) { g.beginPath(); g.moveTo(x, 530); g.lineTo(x, 1024); g.stroke(); }
    for (let y = 530; y < 1024; y += Math.max(6, (y - 512) * 0.22)) { g.beginPath(); g.moveTo(0, y); g.lineTo(2048, y); g.stroke(); }
    // a thin orange horizon line, the app's marker colour
    g.fillStyle = 'rgba(231, 91, 18, 0.55)';
    g.fillRect(0, 511, 2048, 3);
    // wordmark on the wall behind the screen
    g.font = `700 26px ${XF_STACK}`;
    g.textAlign = 'center';
    g.fillStyle = 'rgba(244, 239, 235, 0.10)';
    g.fillText('F I X F R A M E', 1024, 360);
    return c;
  },

  /* ----- the live back camera on a screen inside VR (only on this device; nothing is recorded or sent) ----- */
  async toggleCamera() {
    if (this.cam) { this.stopCamera(); return; }
    this.camBtn.disabled = true;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } });
      if (!this.open) { stream.getTracks().forEach((t) => t.stop()); return; }
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.srcObject = stream;
      await v.play().catch(() => {});
      this.cam = { stream, v, mesh: null, key: '' };
      this.tex.cam = this.tex.cam || this.newTex();
      this.camBtn.setAttribute('aria-pressed', 'true');
      this.layer.classList.add('camera-on');
      if (!this.gyro) this.pitch = -26 * VR_DEG; // look down at it
      this.showHint(VR_TEXT.hintCamera, 3500);
    } catch (e) {
      const name = e && e.name;
      toast(name === 'NotAllowedError' || name === 'SecurityError' ? VR_TEXT.cameraDenied : name === 'NotFoundError' || name === 'OverconstrainedError' ? VR_TEXT.cameraMissing : `${VR_TEXT.cameraFailed}: ${(e && e.message) || e}`, 'err', 6000);
    } finally {
      if (this.camBtn) this.camBtn.disabled = false;
    }
  },
  stopCamera() {
    if (!this.cam) return;
    this.cam.stream.getTracks().forEach((t) => t.stop());
    this.cam.v.srcObject = null;
    this.cam = null;
    if (this.camBtn) this.camBtn.setAttribute('aria-pressed', 'false');
    if (this.layer) this.layer.classList.remove('camera-on');
    if (!this.gyro && this.pitch < -20 * VR_DEG) this.pitch = 0;
  },
  /* The camera screen faces your eyes, tilted like a tablet lying on a desk in front of you. */
  updateCamera() {
    const c = this.cam;
    if (!c || c.v.readyState < 2 || !c.v.videoWidth) return;
    const key = `${c.v.videoWidth}x${c.v.videoHeight}`;
    if (key !== c.key) {
      c.key = key;
      const L = VR_LAYOUT;
      const hw = L.camWidth / 2;
      const hh = hw * (c.v.videoHeight / c.v.videoWidth);
      const centre = [L.camX, L.camY, -L.camDist];
      const d = VRM.norm(centre);
      const r = VRM.norm(VRM.cross(d, [0, 1, 0]));
      c.mesh = this.quad(centre, r, VRM.cross(r, d), hw, hh);
    }
    try { this.upload(this.tex.cam, c.v); } catch (e) { /* frame not ready */ }
  },

  /* The turntable under the 3D model. */
  discCanvas() {
    const c = makeCanvas(512, 512);
    const g = c.getContext('2d');
    const r = g.createRadialGradient(256, 256, 20, 256, 256, 250);
    r.addColorStop(0, 'rgba(58, 50, 45, 0.98)');
    r.addColorStop(0.9, 'rgba(33, 29, 26, 0.98)');
    r.addColorStop(1, 'rgba(33, 29, 26, 0)');
    g.fillStyle = r;
    g.beginPath(); g.arc(256, 256, 250, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(231, 91, 18, 0.9)';
    g.lineWidth = 7;
    g.beginPath(); g.arc(256, 256, 232, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = 'rgba(255, 225, 205, 0.12)';
    g.lineWidth = 2;
    for (let k = 0; k < 24; k++) { const a = (k / 24) * Math.PI * 2; g.beginPath(); g.moveTo(256 + Math.cos(a) * 200, 256 + Math.sin(a) * 200); g.lineTo(256 + Math.cos(a) * 222, 256 + Math.sin(a) * 222); g.stroke(); }
    return c;
  },
  toggleFocus() {
    this.focus = !this.focus;
    this.modelBtn.setAttribute('aria-pressed', String(this.focus));
    this.layer.classList.toggle('model-focus', this.focus);
    if (this.focus) {
      // look straight ahead at the model
      this.yaw = 0; this.pitch = 0;
      if (this.gyro) { const f = VRM.qrot(this.gyro, [0, 0, -1]); this.yawOffset = Math.atan2(f[0], -f[2]); }
      this.showHint(VR_TEXT.hintModel, 3500);
    }
  },
  /* Where the model stands: on its turntable, or up close in front of you (blended while it moves). */
  modelPlace(t) {
    const L = VR_LAYOUT;
    const a = L.modelYaw * VR_DEG;
    const side = { x: Math.sin(a) * L.modelDist, z: -Math.cos(a) * L.modelDist, size: L.modelSize };
    const front = { x: 0, z: -1.35, size: 0.85 };
    const f = this.focusAmt;
    const mix = (k) => side[k] + (front[k] - side[k]) * f;
    const spin = this.focus ? this.modelYaw : t * 0.00035 + this.modelYaw;
    return { x: mix('x'), z: mix('z'), size: mix('size'), yaw: spin, tilt: this.modelTilt * f };
  },
  drawModel(mvp) {
    if (!this.modelBuf) return;
    const p = this.modelPlace(performance.now());
    const size = this.modelBuf.size;
    // turntable (only while the model stands on it)
    if (this.focusAmt < 0.95) {
      const disc = this.discMesh || (this.discMesh = this.quad([0, 0, 0], [1, 0, 0], [0, 0, -1], 1, 1));
      const r = (p.size * Math.max(size[0], size[2])) * 0.62;
      const m = new Float32Array([r, 0, 0, 0, 0, 1, 0, 0, 0, 0, r, 0, p.x, VR_LAYOUT.modelFloor - 0.005, p.z, 1]);
      this.drawMesh(disc, this.tex.disc, VRM.mul(mvp, m), 1 - this.focusAmt);
    }
    // the model turns around its middle; on the turntable its bottom touches the turntable
    const sideMid = VR_LAYOUT.modelFloor + VR_LAYOUT.modelSize * size[1] / 2;
    const mid = sideMid + (-0.12 - sideMid) * this.focusAmt;
    const mdl = Model3D.matrix(p.size, p.yaw, p.tilt, p.x, mid, p.z, size[1] / 2);
    Model3D.draw(this.gl, this.modelProg, this.modelBuf, VRM.mul(mvp, mdl), mdl);
    this.gl.useProgram(this.prog);
  },

  /* The panel under the screen: step number, title, instructions, caution, progress. */
  stepCanvas(st, i, n, progress) {
    const desc = (st.desc || '').trim();
    const cau = (st.caution || '').trim();
    const W = 1024;
    const H = 380;
    const c = this.stepC || (this.stepC = makeCanvas(W, H));
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    vrRound(g, 0, 0, W, H, 22);
    g.fillStyle = 'rgba(20, 17, 15, 0.94)';
    g.fill();
    g.fillStyle = XT.brown;
    g.fillRect(0, 0, 10, H);
    g.textBaseline = 'alphabetic';
    g.fillStyle = XT.brown;
    g.font = `700 150px ${XF_STACK}`;
    g.textAlign = 'left';
    g.fillText(String(i + 1), 44, 160);
    const x = i + 1 >= 10 ? 250 : 170;
    g.fillStyle = XT.grey2;
    g.font = `400 28px ${XF_STACK}`;
    g.fillText(VR_TEXT.stepOf(i + 1, n) + (st.speed !== 1 ? `   ${speedLabel(st.speed)}` : ''), x, 62);
    g.fillStyle = XT.white;
    g.font = `700 46px ${XF_STACK}`;
    let y = vrWrap(g, st.title || VR_TEXT.stepOf(i + 1, n), x, 116, W - x - 40, 52, 2);
    g.fillStyle = XT.grey1;
    g.font = `400 31px ${XF_STACK}`;
    y = vrWrap(g, desc, 44, Math.max(y + 46, 214), W - 88, 39, cau ? 2 : 3);
    if (cau) {
      const cy = H - 72;
      vrRound(g, 44, cy, W - 88, 50, 10);
      g.fillStyle = XT.caution;
      g.fill();
      vrWarn(g, 62, cy + 9, 32);
      g.fillStyle = XT.white;
      g.font = `700 27px ${XF_STACK}`;
      vrWrap(g, cau, 108, cy + 35, W - 180, 30, 1);
    }
    // progress through this step
    g.fillStyle = 'rgba(255,255,255,0.12)';
    g.fillRect(10, H - 8, W - 10, 8);
    g.fillStyle = '#E75B12';
    g.fillRect(10, H - 8, (W - 10) * clamp(progress, 0, 1), 8);
    return c;
  },

  /* The list of all steps, on the left. */
  listCanvas(list, curIndex) {
    const W = 640;
    const H = 860;
    const c = this.listC || (this.listC = makeCanvas(W, H));
    const g = c.getContext('2d');
    g.clearRect(0, 0, W, H);
    vrRound(g, 0, 0, W, H, 22);
    g.fillStyle = 'rgba(20, 17, 15, 0.92)';
    g.fill();
    g.textAlign = 'left';
    g.fillStyle = XT.grey2;
    g.font = `400 26px ${XF_STACK}`;
    g.fillText(VR_TEXT.steps, 40, 58);
    g.fillStyle = XT.white;
    g.font = `700 38px ${XF_STACK}`;
    let y = vrWrap(g, E.P.title || '', 40, 108, W - 80, 44, 2) + 30;
    const rowH = Math.min(84, (H - y - 20) / Math.max(1, list.length));
    list.forEach((s, k) => {
      const top = y + k * rowH;
      if (top + rowH > H - 10) return;
      const now = k === curIndex;
      if (now) { vrRound(g, 20, top + 4, W - 40, rowH - 8, 12); g.fillStyle = 'rgba(231, 91, 18, 0.18)'; g.fill(); g.fillStyle = '#E75B12'; g.fillRect(20, top + 4, 6, rowH - 8); }
      g.fillStyle = now ? '#E75B12' : k < curIndex ? XT.grey3 : XT.brown;
      g.font = `700 ${Math.round(rowH * 0.5)}px ${XF_STACK}`;
      g.fillText(String(k + 1), 44, top + rowH * 0.66);
      g.fillStyle = now ? XT.white : k < curIndex ? XT.grey2 : XT.grey1;
      g.font = `${now ? 700 : 400} ${Math.round(Math.min(30, rowH * 0.38))}px ${XF_STACK}`;
      vrWrap(g, s.title || VR_TEXT.stepOf(k + 1, list.length), 112, top + rowH * 0.62, W - 150, 34, 1);
    });
    return c;
  },

  /* Picture card: the marked-up picture with its caption. */
  async pictureCanvas(pic) {
    const img = await picComposite(pic, 1024);
    if (!img) return null;
    const cap = (pic.caption || '').trim();
    const capH = cap ? 92 : 0;
    const W = img.width + 24;
    const H = img.height + 24 + capH;
    const c = makeCanvas(W, H);
    const g = c.getContext('2d');
    vrRound(g, 0, 0, W, H, 18);
    g.fillStyle = 'rgba(20, 17, 15, 0.94)';
    g.fill();
    g.drawImage(img, 12, 12);
    freeCanvas(img);
    if (cap) {
      g.fillStyle = XT.white;
      g.font = `400 ${Math.round(W / 30)}px ${XF_STACK}`;
      g.textAlign = 'left';
      vrWrap(g, cap, 24, img.height + 12 + capH * 0.62, W - 48, W / 26, 1);
    }
    return c;
  },

  /* Rebuild what depends on the current step. */
  async stepChanged(st) {
    const gl = this.gl;
    const myId = (this.stepId = st.id);
    const list = this.steps();
    this.upload(this.tex.list, this.listCanvas(list, list.indexOf(st)));
    this.listMesh = this.listMesh || this.sideCard(-VR_LAYOUT.sideYaw, 0.2, VR_LAYOUT.sideDist, 0.62, 0.62 * (860 / 640));
    for (const p of this.pics) gl.deleteTexture(p.tex);
    this.pics = [];
    const pics = st.pictures.slice(0, 3);
    const cards = [];
    for (const pic of pics) {
      try { const c = await this.pictureCanvas(pic); if (c) cards.push(c); } catch (e) { /* skipped */ }
      if (!this.open || this.stepId !== myId) return;
    }
    const totalH = 1.7;
    const gap = 0.08;
    const each = cards.length ? (totalH - gap * (cards.length - 1)) / cards.length : 0;
    let top = 0.2 + totalH / 2;
    for (const c of cards) {
      let hh = each / 2;
      let hw = hh * (c.width / c.height);
      if (hw > 0.62) { hw = 0.62; hh = hw * (c.height / c.width); }
      const t = this.newTex();
      this.upload(t, c);
      freeCanvas(c);
      this.pics.push({ tex: t, mesh: this.sideCard(VR_LAYOUT.sideYaw, top - hh, VR_LAYOUT.sideDist, hw, hh) });
      top -= hh * 2 + gap;
    }
  },

  /* Screen shape follows the video (and its turn). */
  updateScreen() {
    const v = vid();
    const s = activeSrc();
    const turn = turnOf(s);
    const w = v.videoWidth || (s && s.width) || 16;
    const hgt = v.videoHeight || (s && s.height) || 9;
    const key = `${w}x${hgt}:${turn}`;
    if (key === this.screenKey) return;
    this.screenKey = key;
    const t = turnedSize(w, hgt, turn);
    const L = VR_LAYOUT;
    let hw = L.screenMaxW / 2;
    let hh = hw * (t.h / t.w);
    if (hh > L.screenMaxH / 2) { hh = L.screenMaxH / 2; hw = hh * (t.w / t.h); }
    this.screenSize = { hw, hh };
    this.screen = this.quad([0, L.screenY, -L.screenDist], [1, 0, 0], [0, 1, 0], hw, hh, turn);
    this.stepMesh = null;
  },

  update() {
    const v = vid();
    this.updateCamera();
    const target = this.focus ? 1 : 0;
    this.focusAmt = (this.focusAmt || 0) + (target - (this.focusAmt || 0)) * 0.12;
    if (Math.abs(this.focusAmt - target) < 0.002) this.focusAmt = target;
    this.updateScreen();
    if (v.readyState >= 2 && (v.currentTime !== this.lastT || !this.videoReady)) {
      try { this.upload(this.tex.video, v); this.videoReady = true; } catch (e) { /* frame not ready */ }
      this.lastT = v.currentTime;
    }
    const st = this.current();
    if (!st) return;
    if (st.id !== this.stepId) this.stepChanged(st);
    // the step panel (redrawn a few times a second for the progress line)
    const now = performance.now();
    if (now - this.panelTick > 200 || this.panelFor !== st.id) {
      this.panelTick = now;
      this.panelFor = st.id;
      const list = this.steps();
      const i = list.indexOf(st);
      const prog = (E.t - st.start) / Math.max(0.05, st.end - st.start);
      this.upload(this.tex.step, this.stepCanvas(st, i, list.length, prog));
      if (!this.stepMesh) {
        const { hh } = this.screenSize;
        const ph = 0.9 * (380 / 1024);
        this.stepMesh = this.quad([0, VR_LAYOUT.screenY - hh - 0.1 - ph, -VR_LAYOUT.screenDist + 0.2], [1, 0, 0], VRM.norm([0, 1, 0.3]), 0.9, ph);
      }
      this.title.textContent = `${i + 1}/${list.length}  ${st.title || ''}`;
      const playing = !v.paused || Play.hold;
      if (this.playBtn.dataset.p !== String(playing)) {
        this.playBtn.dataset.p = String(playing);
        this.playBtn.replaceChildren(icon(playing ? 'pause' : 'play'));
        this.playBtn.setAttribute('aria-label', playing ? VR_TEXT.pause : VR_TEXT.play);
      }
    }
  },

  drawMesh(m, tex, mvp, alpha = 1) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, m.pb);
    gl.enableVertexAttribArray(this.loc.p);
    gl.vertexAttribPointer(this.loc.p, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, m.ub);
    gl.enableVertexAttribArray(this.loc.uv);
    gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.ib);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniformMatrix4fv(this.loc.m, false, mvp);
    gl.uniform1f(this.loc.a, alpha);
    gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_SHORT, 0);
  },

  draw(mvp) {
    const gl = this.gl;
    gl.useProgram(this.prog);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    const dim = 1 - 0.75 * (this.focusAmt || 0);
    this.drawMesh(this.room, this.tex.room, mvp);
    if (this.screen) this.drawMesh(this.screen, this.tex.video, mvp, dim);
    if (this.stepMesh) this.drawMesh(this.stepMesh, this.tex.step, mvp, dim);
    if (this.listMesh) this.drawMesh(this.listMesh, this.tex.list, mvp, dim);
    for (const p of this.pics) this.drawMesh(p.mesh, p.tex, mvp, dim);
    if (this.cam && this.cam.mesh) this.drawMesh(this.cam.mesh, this.tex.cam, mvp);
    this.drawModel(mvp);
  },

  loop() {
    cancelAnimationFrame(this.raf);
    const tick = () => {
      if (!this.open || this.xr) return;
      this.raf = requestAnimationFrame(tick);
      const gl = this.gl;
      this.update();
      const W = this.canvas.width;
      const H = this.canvas.height;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, W, H);
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const rot = VRM.inv3(VRM.fromQuat(this.orientation()));
      if (!this.stereo) {
        // on a narrow (portrait) screen, widen the view so the whole video screen fits
        let fov = this.fov;
        if (this.screenSize) {
          const half = Math.atan((this.screenSize.hw + 0.12) / VR_LAYOUT.screenDist);
          fov = clamp(Math.max(fov, (2 * Math.atan(Math.tan(half) / (W / H))) / VR_DEG), 40, 110);
        }
        this.fovNow = fov;
        this.draw(VRM.mul(VRM.persp(fov * VR_DEG, W / H, 0.05, 100), rot));
        return;
      }
      const half = Math.floor(W / 2);
      const proj = VRM.persp(90 * VR_DEG, half / H, 0.05, 100);
      this.fovNow = 90;
      [[0, 1], [1, -1]].forEach(([i, sign]) => {
        gl.viewport(i * half, 0, half, H);
        this.draw(VRM.mul(proj, VRM.mul(VRM.move((sign * 0.064) / 2, 0, 0), rot)));
      });
    };
    this.raf = requestAnimationFrame(tick);
  },
};

/* ---------- canvas helpers for the panels ---------- */
function vrRound(g, x, y, w, hgt, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + hgt, r);
  g.arcTo(x + w, y + hgt, x, y + hgt, r);
  g.arcTo(x, y + hgt, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
/* Writes text in up to maxLines lines; returns the y of the last line. */
function vrWrap(g, text, x, y, maxW, lh, maxLines) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  let line = '';
  let n = 0;
  for (let k = 0; k < words.length; k++) {
    const test = line ? `${line} ${words[k]}` : words[k];
    if (g.measureText(test).width > maxW && line) {
      if (n === maxLines - 1) { g.fillText(`${line}…`, x, y); return y; }
      g.fillText(line, x, y);
      y += lh;
      n++;
      line = words[k];
    } else line = test;
  }
  if (line) g.fillText(line, x, y);
  return y;
}
function vrWarn(g, x, y, s) {
  g.beginPath();
  g.moveTo(x + s / 2, y);
  g.lineTo(x + s, y + s * 0.9);
  g.lineTo(x, y + s * 0.9);
  g.closePath();
  g.fillStyle = XT.white;
  g.fill();
  g.fillStyle = XT.caution;
  g.fillRect(x + s / 2 - 2, y + s * 0.3, 4, s * 0.32);
  g.fillRect(x + s / 2 - 2, y + s * 0.7, 4, 4);
}

document.getElementById('btn-vr').addEventListener('click', () => VR.start());
