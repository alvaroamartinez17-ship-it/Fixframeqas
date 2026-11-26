/* ============================================================================================================
   mp4-sound-track.js
   What it does:    Adds a sound track to a finished MP4 without touching the picture. The video file is kept
                   byte for byte; its index (moov box) is renamed to "free", and the new sound plus a new index are
                   appended at the end. Used by sound-export.js.
   Change here:     Nothing.
   Engine: better leave it as it is.
   ============================================================================================================ */
/* ===== MP4: add a sound track without touching the picture =====
   The original file is kept byte for byte. Its index (moov) is switched off,
   the new sound and a new index are appended at the end. */
const MP4 = (() => {
  const u32 = (dv, o) => dv.getUint32(o), str4 = (dv, o) => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  async function topBoxes(file) {
    const out = []; let pos = 0;
    while (pos + 8 <= file.size) {
      const dv = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
      let size = u32(dv, 0), hdr = 8; const type = str4(dv, 4);
      if (size === 1) { size = u32(dv, 8) * 4294967296 + u32(dv, 12); hdr = 16; }
      const open = size === 0; if (open) size = file.size - pos;
      if (size < hdr || !/^[\x20-\x7e]{4}$/.test(type)) throw new Error('not an MP4 file');
      out.push({ type, pos, size, hdr, open }); pos += size;
    }
    return out;
  }
  function children(dv, start, end) {
    const out = []; let p = start;
    while (p + 8 <= end) { let size = u32(dv, p), hdr = 8; if (size === 1) { size = u32(dv, p + 8) * 4294967296 + u32(dv, p + 12); hdr = 16; } if (size === 0) size = end - p; if (size < 8) break; out.push({ type: str4(dv, p + 4), pos: p, size, hdr }); p += size; }
    return out;
  }
  const find = (dv, box, type) => children(dv, box.pos + box.hdr, box.pos + box.size).find(b => b.type === type);

  async function inspect(file) {
    const boxes = await topBoxes(file);
    const ftyp = boxes.find(b => b.type === 'ftyp'), moovB = boxes.find(b => b.type === 'moov');
    if (!moovB) throw new Error('no index (moov) found');
    const info = { boxes, moovB, fragmented: boxes.some(b => b.type === 'moof'), brand: '', tracks: [] };
    if (ftyp) info.brand = str4(new DataView(await file.slice(ftyp.pos + 8, ftyp.pos + 12).arrayBuffer()), 0);
    if (moovB.size > 64 * 1048576) throw new Error('index too large');
    const buf = await file.slice(moovB.pos, moovB.pos + moovB.size).arrayBuffer(), dv = new DataView(buf);
    const moov = { pos: 0, size: moovB.size, hdr: moovB.hdr };
    info.moov = buf;
    for (const b of children(dv, moov.hdr, moov.size)) {
      if (b.type === 'mvhd') { const v = dv.getUint8(b.pos + 8); info.mvhd = b; info.mvhdV = v; info.timescale = u32(dv, b.pos + (v ? 28 : 20)); info.duration = v ? u32(dv, b.pos + 32) * 4294967296 + u32(dv, b.pos + 36) : u32(dv, b.pos + 24); }
      if (b.type === 'mvex') info.fragmented = true;
      if (b.type === 'trak') {
        const tk = find(dv, b, 'tkhd'), md = find(dv, b, 'mdia'), hd = md && find(dv, md, 'hdlr');
        info.tracks.push({ box: b, id: tk ? u32(dv, tk.pos + (dv.getUint8(tk.pos + 8) ? 28 : 20)) : 0, kind: hd ? str4(dv, hd.pos + 16) : '' });
      }
    }
    info.hasVideo = info.tracks.some(t => t.kind === 'vide'); info.hasSound = info.tracks.some(t => t.kind === 'soun');
    info.canRemux = !!(info.mvhd && info.hasVideo && !info.fragmented && info.brand !== 'qt  ');
    return info;
  }

  /* --- writing --- */
  const cat = parts => { let n = 0; for (const p of parts) n += p.length; const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; };
  const be = (...v) => { const o = new Uint8Array(v.length * 4), d = new DataView(o.buffer); v.forEach((x, i) => d.setUint32(i * 4, x >>> 0)); return o; };
  const be16 = (...v) => { const o = new Uint8Array(v.length * 2), d = new DataView(o.buffer); v.forEach((x, i) => d.setUint16(i * 2, x)); return o; };
  const txt = s => Uint8Array.from(s, c => c.charCodeAt(0));
  const box = (type, ...parts) => { const body = cat(parts); return cat([be(body.length + 8), txt(type), body]); };
  const full = (type, vf, ...parts) => box(type, be(vf), ...parts);
  const desc = (tag, body) => { const n = body.length; return cat([Uint8Array.of(tag, 0x80 | (n >> 21) & 127, 0x80 | (n >> 14) & 127, 0x80 | (n >> 7) & 127, n & 127), body]); };
  const MATRIX = be(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

  function audioTrak(a, id, movieScale, chunkOffsets, perChunk) {
    const n = a.sizes.length, FL = a.frameLen || 1024, mediaDur = n * FL, movieDur = Math.round(mediaDur / a.sampleRate * movieScale);
    const esds = a.codec === 'opus' ? null : full('esds', 0, desc(3, cat([be16(id), Uint8Array.of(0),
      desc(4, cat([Uint8Array.of(0x40, 0x15, 0, 0x18, 0), be(a.bitrate, a.bitrate), desc(5, a.asc)])), desc(6, Uint8Array.of(2))])));
    const entryHead = [be(0), be16(0, 1), be(0, 0), be16(a.channels, 16, 0, 0), be(a.sampleRate * 65536)];
    let entry;
    if (a.codec === 'opus') { // OpusHead (little endian) -> dOps (big endian)
      const hd = a.head && a.head.length >= 19 ? new DataView(a.head.buffer, a.head.byteOffset, a.head.byteLength) : null;
      entry = box('Opus', ...entryHead, box('dOps', Uint8Array.of(0, a.channels), be16(hd ? hd.getUint16(10, true) : 312), be(48000), be16(0), Uint8Array.of(0)));
    } else entry = box('mp4a', ...entryHead, esds);
    const stsc = [[1, perChunk, 1]], last = n - (chunkOffsets.length - 1) * perChunk;
    if (chunkOffsets.length > 1 && last !== perChunk) stsc.push([chunkOffsets.length, last, 1]); else if (chunkOffsets.length === 1) stsc[0][1] = n;
    const co = new Uint8Array(chunkOffsets.length * 8), cd = new DataView(co.buffer);
    chunkOffsets.forEach((o, i) => { cd.setUint32(i * 8, Math.floor(o / 4294967296)); cd.setUint32(i * 8 + 4, o >>> 0); });
    const stbl = box('stbl', full('stsd', 0, be(1), entry), full('stts', 0, be(1, n, FL)), full('stsc', 0, be(stsc.length), ...stsc.map(e => be(...e))),
      full('stsz', 0, be(0, n), be(...a.sizes)), full('co64', 0, be(chunkOffsets.length), co));
    return box('trak',
      full('tkhd', 7, be(0, 0, id, 0, movieDur, 0, 0), be16(0, 1, 0x0100, 0), MATRIX, be(0, 0)),
      box('mdia', full('mdhd', 0, be(0, 0, a.sampleRate, mediaDur), be16(0x55c4, 0)),
        full('hdlr', 0, be(0), txt('soun'), be(0, 0, 0), txt('Sound\0')),
        box('minf', full('smhd', 0, be(0)), box('dinf', full('dref', 0, be(1), full('url ', 1))), stbl)));
  }

  /* a: { sampleRate, channels, bitrate, asc: Uint8Array, frames: Uint8Array[] } -> Blob */
  function addSound(file, info, a) {
    const dv = new DataView(info.moov), src = new Uint8Array(info.moov);
    a.sizes = a.frames.map(f => f.length);
    const mdatBody = a.sizes.reduce((x, y) => x + y, 0), mdatHdr = mdatBody + 8 > 0xffffffff ? 16 : 8;
    const perChunk = 43, offs = []; let p = file.size + mdatHdr;
    a.sizes.forEach((s, i) => { if (i % perChunk === 0) offs.push(p); p += s; });
    const id = Math.max(0, ...info.tracks.map(t => t.id)) + 1;
    const mv = src.slice(info.mvhd.pos, info.mvhd.pos + info.mvhd.size), mdv = new DataView(mv.buffer);
    const aDur = Math.round(a.sizes.length * (a.frameLen || 1024) / a.sampleRate * info.timescale), dur = Math.max(info.duration, aDur);
    if (info.mvhdV) { mdv.setUint32(32, Math.floor(dur / 4294967296)); mdv.setUint32(36, dur >>> 0); } else mdv.setUint32(24, dur);
    mdv.setUint32(mv.length - 4, id + 1);
    const vids = info.tracks.filter(t => t.kind === 'vide').map(t => src.subarray(t.box.pos, t.box.pos + t.box.size));
    const moov = box('moov', mv, ...vids, audioTrak(a, id, info.timescale, offs, perChunk));
    const parts = [], mb = info.moovB, lastB = info.boxes[info.boxes.length - 1];
    parts.push(file.slice(0, mb.pos + 4), txt('free'));
    if (lastB.open && lastB !== mb) { // a box that "runs to the end of the file" gets its real size
      if (lastB.size > 0xffffffff) throw new Error('file layout not supported');
      parts.push(file.slice(mb.pos + 8, lastB.pos), be(lastB.size), file.slice(lastB.pos + 4));
    } else parts.push(file.slice(mb.pos + 8));
    if (mb.open) throw new Error('file layout not supported');
    parts.push(mdatHdr === 8 ? cat([be(mdatBody + 8), txt('mdat')]) : cat([be(1), txt('mdat'), be(Math.floor((mdatBody + 16) / 4294967296), (mdatBody + 16) >>> 0)]));
    parts.push(...a.frames, moov);
    return new Blob(parts, { type: 'video/mp4' });
  }
  return { inspect, addSound };
})();
