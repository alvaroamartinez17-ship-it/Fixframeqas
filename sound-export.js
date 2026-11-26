/* ============================================================================================================
   sound-export.js
   What it does:    "Add sound" in the video export. After the MP4 is made, the Standard music is laid under it,
                   following the parts of the guide: presentation (brand intro + title card), safety, steps,
                   closing; a soft tone marks the start of the safety part; the music fades out at the end.
                   Everything happens on this device: the music files come with the app (snd-*.m4a).
                   The picture is not touched: the sound track is added to the finished file (mp4-sound-track.js).
   Change here:     Volumes and the tone in settings.js (SOUND).
   Medium: change values, not the structure.
   Technical note:  parts of the timeline -> music clips -> mixed in pieces of SOUND.pieceSeconds with
                   OfflineAudioContext (keeps memory low on phones) -> AudioEncoder (AAC, else Opus) ->
                   MP4.addSound.
   ============================================================================================================ */

/* The Standard music: one file per part. samples = exact length at 48 kHz (the files may carry a short lead-in). */
const SOUND_FILES = {
  opening: { file: 'snd-std1.m4a', samples: 846720 },
  calm: { file: 'snd-std2.m4a', samples: 641455 },
  steady: { file: 'snd-std3.m4a', samples: 962182 },
  tone: { file: 'snd-chime.m4a', samples: 114660 },
};
const SOUND_PARTS = { presentation: 'opening', safety: 'calm', steps: 'steady', closing: 'opening' };

/* Where the parts of the exported video are, in seconds. Fixframe knows this from its own timeline. */
function soundPlan(segs, total) {
  let presentationEnd = 0;
  let safetyEnd = 0;
  let closingStart = total;
  for (const s of segs) {
    if (s.kind === 'intro' || s.slot === 'intro') presentationEnd = Math.max(presentationEnd, s.t1);
    if (s.kind === 'safety' || s.slot === 'safetyVideo') safetyEnd = Math.max(safetyEnd, s.t1);
    if (s.slot === 'outro') closingStart = Math.min(closingStart, s.t0);
  }
  safetyEnd = Math.max(safetyEnd, presentationEnd);
  closingStart = Math.max(closingStart, safetyEnd);
  return { presentationEnd, safetyEnd, closingStart };
}

/* Plan -> list of sounds with start, end, volume, fade in / fade out. Neighbouring parts overlap 0.35 s and cross-fade. */
function soundClips(plan, D) {
  const spans = [
    ['presentation', 0, plan.presentationEnd],
    ['safety', plan.presentationEnd, plan.safetyEnd],
    ['steps', plan.safetyEnd, plan.closingStart],
    ['closing', plan.closingStart, D],
  ];
  const out = [];
  for (const [part, s, e] of spans) {
    const len = e - s;
    if (len < 0.3) continue;
    const first = s <= 0.01;
    const last = e >= D - 0.01;
    out.push({ sound: SOUND_PARTS[part], start: first ? 0 : Math.max(0, s - 0.35), end: last ? D : e + 0.35, vol: SOUND.volumes[part],
      fadeIn: first ? 0.3 : 0.7, fadeOut: last ? Math.min(3, len / 2) : 0.7, loop: true });
  }
  if (SOUND.attentionTone && plan.safetyEnd - plan.presentationEnd >= 0.3) {
    out.push({ sound: 'tone', start: plan.presentationEnd, end: D, vol: SOUND.toneVolume, fadeIn: 0, fadeOut: 0, loop: false });
  }
  return out;
}

/* Reads the music files that come with the app (from the offline copy) and turns them into sound samples. */
async function loadSounds(names) {
  const dec = new OfflineAudioContext(2, 1, 48000);
  const out = {};
  for (const name of new Set(names)) {
    const f = SOUND_FILES[name];
    const r = await fetch(f.file);
    if (!r.ok) throw new Error('a music file of the app is missing');
    const ab = await r.arrayBuffer();
    let b = await new Promise((res, rej) => { const p = dec.decodeAudioData(ab, res, rej); if (p && p.catch) p.catch(rej); });
    if (b.length > f.samples + 8) {
      // some browsers keep the encoder's lead-in silence: cut it off so the loops join without a gap
      const from = Math.min(1024, b.length - f.samples);
      const t = new AudioBuffer({ numberOfChannels: b.numberOfChannels, length: f.samples, sampleRate: b.sampleRate });
      for (let c = 0; c < b.numberOfChannels; c++) t.getChannelData(c).set(b.getChannelData(c).subarray(from, from + f.samples));
      b = t;
    }
    out[name] = b;
  }
  return out;
}

/* Puts the sounds of the video time t0 … into an OfflineAudioContext c (which starts at its own time 0). */
function scheduleSounds(c, t0, D, clips, bufs) {
  const at = (t) => t - t0;
  const comp = c.createDynamicsCompressor(); // keeps peaks below full level
  comp.threshold.value = -5; comp.knee.value = 5; comp.ratio.value = 12; comp.attack.value = 0.003; comp.release.value = 0.15;
  comp.connect(c.destination);
  // a volume curve given as points [time, volume]; the value at t0 is worked out when t0 lies between two points
  const env = (param, pts) => {
    let v0 = pts[0][1];
    for (let i = 0; i < pts.length; i++) {
      const [a, va] = pts[i];
      const nx = pts[i + 1];
      if (t0 >= a) v0 = nx && t0 < nx[0] && nx[0] > a ? va + ((nx[1] - va) * (t0 - a)) / (nx[0] - a) : va;
    }
    param.setValueAtTime(v0, 0);
    for (const [t, v] of pts) if (t > t0) param.linearRampToValueAtTime(v, at(t));
  };
  for (const m of clips) {
    const b = bufs[m.sound];
    let end = Math.min(m.end, D);
    if (!m.loop) end = Math.min(end, m.start + b.duration);
    const len = end - m.start;
    if (len <= 0.05 || end <= t0) continue;
    let fi = Math.max(0.01, m.fadeIn);
    let fo = Math.max(0.01, m.fadeOut);
    if (fi + fo > len) { const k = len / (fi + fo); fi *= k; fo *= k; }
    const g = c.createGain();
    g.connect(comp);
    env(g.gain, [[m.start - 1, 0], [m.start, 0], [m.start + fi, m.vol], [end - fo, m.vol], [end, 0]]);
    const x = c.createBufferSource();
    x.buffer = b;
    x.loop = m.loop;
    x.connect(g);
    const begin = Math.max(m.start, t0);
    let off = begin - m.start;
    if (m.loop) off %= b.duration;
    x.start(at(begin), Math.max(0, off));
    x.stop(at(end));
  }
}

/* Adds the sound to a finished MP4 (Blob). Returns a new Blob, or throws with a message for the user. */
async function addSoundToVideo(blob, plan, onProgress, signal) {
  const say = (frac, text) => onProgress && onProgress(frac, text);
  const stop = () => { if (signal && signal.aborted) throw new DOMException('Export stopped', 'AbortError'); };
  if (!('AudioEncoder' in window) || !('OfflineAudioContext' in window)) throw new Error('this browser cannot write sound into a video');
  const info = await MP4.inspect(blob);
  if (!info.canRemux) throw new Error('the video file could not take a sound track');
  const D = info.duration / info.timescale;
  const clips = soundClips(plan, D);
  say(0, 'Loading music…');
  const bufs = await loadSounds(clips.map((c) => c.sound));
  stop();
  const enc = await openSoundEncoder();
  if (!enc) throw new Error('this browser cannot write sound into a video');
  const RATE = 48000;
  const piece = SOUND.pieceSeconds * RATE;
  const totalSamples = Math.ceil(D * RATE);
  for (let start = 0; start < totalSamples; start += piece) {
    stop();
    const n = Math.min(piece, totalSamples - start);
    // each piece starts half a second early and that half second is dropped: the compressor has a short delay and
    // a memory, and they must be "warm" at the joint, otherwise every joint would click
    const lead = Math.min(start, RATE / 2);
    const oc = new OfflineAudioContext(2, n + lead, RATE);
    scheduleSounds(oc, (start - lead) / RATE, D, clips, bufs);
    let buf = await oc.startRendering();
    if (lead) {
      const cut = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: RATE });
      for (let c = 0; c < 2; c++) cut.getChannelData(c).set(buf.getChannelData(c).subarray(lead, lead + n));
      buf = cut;
    }
    await enc.add(buf, start);
    say((start + n) / totalSamples, 'Adding sound…');
  }
  const a = await enc.finish();
  return MP4.addSound(blob, info, a);
}

/* The 2-byte AAC setup the MP4 file needs: AAC-LC, 48000 Hz, stereo = 0x11 0x90.
   Safari on iPhone (WebKit bug 302253, fixed in WebKit in Oct 2026) hands over a wrongly packed setup; written into the
   file as it is, the sound track is silent. So the browser's setup is used only if it says exactly what was asked for. */
function aacConfig(desc) {
  const ok = desc && desc.length === 2 && (desc[0] >> 3) === 2 && (((desc[0] & 7) << 1) | (desc[1] >> 7)) === 3 && ((desc[1] >> 3) & 15) === 2;
  return ok ? desc : Uint8Array.of(0x11, 0x90);
}

/* The sound encoder: AAC where the browser has it, else Opus. Fed piece by piece. */
async function openSoundEncoder() {
  if (!('AudioEncoder' in window)) return null;
  for (const codec of ['mp4a.40.2', 'opus']) {
    const cfg = { codec, sampleRate: 48000, numberOfChannels: 2, bitrate: codec === 'opus' ? 128000 : 160000 };
    try { if (!(await AudioEncoder.isConfigSupported(cfg)).supported) continue; } catch (e) { continue; }
    const frames = [];
    let desc = null;
    let err = null;
    const enc = new AudioEncoder({
      output: (chunk, meta) => {
        const u = new Uint8Array(chunk.byteLength);
        chunk.copyTo(u);
        frames.push(u);
        const d = meta && meta.decoderConfig && meta.decoderConfig.description;
        if (d && !desc) desc = new Uint8Array(d.buffer ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d);
      },
      error: (e) => { err = e; },
    });
    try { enc.configure(cfg); } catch (e) { continue; }
    return {
      async add(buf, offset) {
        const L = buf.getChannelData(0);
        const R = buf.getChannelData(1);
        for (let i = 0; i < buf.length; i += 48000) {
          if (err) throw err;
          const n = Math.min(48000, buf.length - i);
          const data = new Float32Array(n * 2);
          data.set(L.subarray(i, i + n), 0);
          data.set(R.subarray(i, i + n), n);
          const ad = new AudioData({ format: 'f32-planar', sampleRate: 48000, numberOfFrames: n, numberOfChannels: 2, timestamp: Math.round((offset + i) / 48000 * 1e6), data });
          enc.encode(ad);
          ad.close();
          while (enc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 8));
        }
      },
      async finish() {
        await enc.flush();
        enc.close();
        if (err) throw err;
        if (!frames.length) throw new Error('no sound was written');
        if (codec === 'opus') return { codec: 'opus', frameLen: 960, sampleRate: 48000, channels: 2, bitrate: cfg.bitrate, head: desc, frames };
        const adts = (f) => f.length > 7 && f[0] === 0xff && (f[1] & 0xf6) === 0xf0;
        const out = !desc && adts(frames[0]) ? frames.map((f) => f.subarray(f[1] & 1 ? 7 : 9)) : frames;
        return { codec: 'aac', sampleRate: 48000, channels: 2, bitrate: cfg.bitrate, asc: aacConfig(desc), frames: out };
      },
    };
  }
  return null;
}
