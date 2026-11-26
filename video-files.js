/* ============================================================================================================
   video-files.js
   What it does:    Opens a video in the background, jumps to an exact frame, takes a still picture, makes the
                   small preview strip.
   Change here:     Nothing.
   Engine room: better leave it as it is.
   Technical note:  Video helpers: hidden decoders, frame-accurate seeking, frame capture, preview strip.
   ============================================================================================================ */
function createVideo(src) {
  const v = document.createElement('video');
  v.muted = true;
  v.defaultMuted = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.setAttribute('webkit-playsinline', '');
  v.setAttribute('muted', '');
  v.preload = 'auto';
  v.className = 'offscreen-video';
  document.body.appendChild(v);
  v.src = src;
  return v;
}
function disposeVideo(v) {
  if (!v) return;
  try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* ignore */ }
  v.remove();
}
function waitFor(target, okEvent, badEvent, ms) {
  return new Promise((resolve, reject) => {
    let timer = 0;
    const cleanup = () => {
      clearTimeout(timer);
      target.removeEventListener(okEvent, onOk);
      if (badEvent) target.removeEventListener(badEvent, onBad);
    };
    const onOk = () => { cleanup(); resolve(); };
    const onBad = () => { cleanup(); reject(target.error || new Error(badEvent)); };
    target.addEventListener(okEvent, onOk);
    if (badEvent) target.addEventListener(badEvent, onBad);
    if (ms) timer = setTimeout(() => { cleanup(); reject(new Error('Timed out waiting for ' + okEvent)); }, ms);
  });
}
async function videoReady(v, ms = 20000) {
  if (v.error) throw v.error;
  if (!(v.readyState >= 1)) await waitFor(v, 'loadedmetadata', 'error', ms);
  if (!isFinite(v.duration) || !v.duration) {
    // Some recordings report an unknown duration until the end has been read.
    const p = waitFor(v, 'durationchange', null, 6000).catch(() => {});
    v.currentTime = 1e7;
    await p;
    v.currentTime = 0;
    await waitFor(v, 'seeked', null, 6000).catch(() => {});
  }
  if (!v.videoWidth) await waitFor(v, 'resize', null, 3000).catch(() => {});
}
async function ensureFrameData(v) {
  if (v.readyState >= 2) return;
  await waitFor(v, 'loadeddata', 'error', 10000).catch(() => {});
}
async function probeVideo(url) {
  const v = createVideo(url);
  try {
    await videoReady(v);
    if (!v.videoWidth || !isFinite(v.duration) || v.duration <= 0) throw new Error('No playable video track');
    return { duration: v.duration, width: v.videoWidth, height: v.videoHeight };
  } finally { disposeVideo(v); }
}

const SeekTuning = { useRVFC: true, misses: 0 };
function seekTo(v, t) {
  const dur = isFinite(v.duration) ? v.duration : t + 1;
  t = clamp(t, 0, Math.max(0, dur - 0.001));
  return new Promise((resolve) => {
    let finished = false;
    let guard = 0;
    const done = () => {
      if (finished) return;
      finished = true;
      clearTimeout(guard);
      v.removeEventListener('seeked', onSeeked);
      resolve();
    };
    const onSeeked = () => {
      // Wait until the new frame is actually presented, so drawImage() does not grab the old one.
      if (SeekTuning.useRVFC && typeof v.requestVideoFrameCallback === 'function') {
        let got = false;
        const tm = setTimeout(() => {
          if (got) return;
          if (++SeekTuning.misses >= 3) SeekTuning.useRVFC = false;
          done();
        }, 120);
        v.requestVideoFrameCallback(() => { got = true; SeekTuning.misses = 0; clearTimeout(tm); done(); });
      } else done();
    };
    guard = setTimeout(done, 6000);
    v.addEventListener('seeked', onSeeked);
    v.currentTime = t;
  });
}
function fitRect(sw, sh, W, H) {
  const s = Math.min(W / sw, H / sh);
  const w = sw * s;
  const hh = sh * s;
  return { x: (W - w) / 2, y: (H - hh) / 2, w, h: hh };
}
/* ---- Turning a video (a video recorded upside down or sideways) --------------------------------------------------
   Each video of a guide has "turn": how many quarter turns clockwise it is shown (0, 1 = 90°, 2 = 180°, 3 = 270°).
   The file itself is never changed: the turn is applied whenever a frame is shown, captured or exported. */
function turnOf(src) { return ((src && src.turn) | 0) & 3; }
function turnedSize(w, h, turn) { return turn % 2 ? { w: h, h: w } : { w, h }; }
/* Draws a video frame (or anything drawable) turned, so that it fills the box x, y, w, h. */
function drawTurned(ctx, src, turn, x, y, w, h) {
  const draw = (dx, dy, dw, dh) => (src.drawTo ? src.drawTo(ctx, dx, dy, dw, dh) : ctx.drawImage(src, dx, dy, dw, dh));
  if (!turn) { draw(x, y, w, h); return; }
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2);
  ctx.rotate((turn * Math.PI) / 2);
  const dw = turn % 2 ? h : w;
  const dh = turn % 2 ? w : h;
  draw(-dw / 2, -dh / 2, dw, dh);
  ctx.restore();
}
/* The same frame as a drawable that is already turned (used by the export). */
function turnedSource(src, turn) {
  if (!turn || !src) return src;
  const t = turnedSize(src.videoWidth || src.width, src.videoHeight || src.height, turn);
  return { videoWidth: t.w, videoHeight: t.h, drawTo: (ctx, x, y, w, h) => drawTurned(ctx, src, turn, x, y, w, h) };
}

function frameCanvas(v, maxSide, turn = 0) {
  const t = turnedSize(v.videoWidth || 640, v.videoHeight || 360, turn);
  const s = Math.min(1, maxSide / Math.max(t.w, t.h));
  const c = makeCanvas(t.w * s, t.h * s);
  drawTurned(c.getContext('2d'), v, turn, 0, 0, c.width, c.height);
  return c;
}
async function grabFrameBlob(v, t, maxSide = 1920, turn = 0) {
  await seekTo(v, t);
  const c = frameCanvas(v, maxSide, turn);
  const blob = await canvasToBlob(c, 'image/jpeg', 0.92);
  const out = { blob, w: c.width, h: c.height };
  freeCanvas(c);
  return out;
}
async function makeThumbs(url, duration, onThumb, isCancelled, turn = 0) {
  const v = createVideo(url);
  try {
    await videoReady(v);
    await ensureFrameData(v);
    const n = clamp(Math.round(duration / 2), 8, 48);
    const th = 72;
    const ts = turnedSize(v.videoWidth || 16, v.videoHeight || 9, turn);
    const tw = Math.max(32, Math.round(th * (ts.w / ts.h)));
    const c = makeCanvas(tw, th);
    const ctx = c.getContext('2d');
    const out = [];
    for (let i = 0; i < n; i++) {
      if (isCancelled && isCancelled()) return null;
      const t = ((i + 0.5) * duration) / n;
      await seekTo(v, t);
      drawTurned(ctx, v, turn, 0, 0, tw, th);
      const item = { t, src: c.toDataURL('image/jpeg', 0.62) };
      out.push(item);
      if (onThumb) onThumb(item, i, n);
    }
    freeCanvas(c);
    return out;
  } finally { disposeVideo(v); }
}
