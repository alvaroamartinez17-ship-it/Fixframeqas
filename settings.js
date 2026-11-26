/* ============================================================================================================
   FIXFRAME SETTINGS — the file to change first.
   ------------------------------------------------------------------------------------------------------------
   Everything here is plain values: texts in 'quotes', numbers, lists in [square brackets], groups in {curly brackets}.
   Change the value, keep the quotes, commas and brackets as they are. Lines starting with // are notes for people;
   the app ignores them. After a change: also change the version (see the first value), then upload the file.
   If something goes wrong, the app usually shows an empty screen: undo the last change (GitHub keeps every old version).
   ============================================================================================================ */

/* ---- Version ---------------------------------------------------------------------------------------------------
   Shown in Settings. Raise it with every change you publish, AND write the same number in sw.js (line 2),
   otherwise phones and laptops will not see the change when you tap "Check for updates". */
const APP_VERSION = '2.4.0';

/* ---- Fixed texts -----------------------------------------------------------------------------------------------
   privacy:  shown on the start screen and under Settings → Privacy. Keep it true: it describes what the app does.
   editFile: explains the edit file (export screen, guide info, and inside the file itself). */
const TEXTS = {
  privacy: "Your videos and project data are processed locally in this browser. Fixframe does not upload them to its server. Files leave the app only when you choose to save, download, export or share them.",
  editFile: "It does not contain the full video. It contains project information and a small preview image for each source video.",
};

/* ---- Speeds a step can have -------------------------------------------------------------------------------------
   0.5 = half speed (slow motion), 1 = normal, 2 = twice as fast … Shown as buttons on each step. */
const SPEEDS = [0.5, 1, 2, 4, 8, 16];

/* ---- How long a brand picture is shown (brand intro, safety picture, closing), in seconds ----------------------- */
const PICTURE_SHOW_SECONDS = [3, 5, 8, 10];

/* ---- Export formats ----------------------------------------------------------------------------------------------
   The formats on the export screen, in this order. id must stay as it is; name and desc are the texts shown. */
const FORMATS = [
  { id: 'mp4', name: 'Video (MP4)', icon: 'film', desc: 'Title cards, step captions and speed-ups' },
  { id: 'vr360', name: 'VR video (360°)', icon: 'vr', desc: 'For YouTube VR and VR headsets' },
  { id: 'pdf', name: 'PDF', icon: 'pdf', desc: 'Printable guide' },
  { id: 'docx', name: 'Word', icon: 'word', desc: 'Editable .docx' },
  { id: 'edit', name: 'Edit file', icon: 'editfile', desc: 'Hand over to continue editing. Goes with the video, not instead of it.' },
];

/* ---- Sound for the video export ("Add sound") -------------------------------------------------------------------
   The Standard music under the video, one piece per part (the pieces are in sound-export.js, SOUND_PARTS).
   volumes:       loudness of the music in each part: 0 = silent, 1 = full.
   attentionTone: true = a soft tone at the start of the safety part, false = none.
   toneVolume:    loudness of that tone (0.16 = about as loud as the music).
   pieceSeconds:  the sound is mixed in pieces of this many seconds; smaller uses less memory on phones. */
const SOUND = {
  volumes: { presentation: 0.7, safety: 0.45, steps: 0.5, closing: 0.7 },
  attentionTone: true,
  toneVolume: 0.16,
  pieceSeconds: 30,
};

/* ---- Starting options of each export format ---------------------------------------------------------------------
   What is switched on when a guide is exported for the first time (each guide then remembers its own choice).
   true = on, false = off. res: 480 or 1080. aspect: 'source', '16:9', '9:16' or '1:1'. paper: 'a4' or 'letter'.
   sound: true = "Add sound" is already on. */
const EX_DEFAULTS = {
  fmt: 'mp4',
  mp4: { res: '1080', aspect: '16:9', fps: '30', intro: true, captions: true, pictures: true, picDur: '3', brandIntro: true, safety: true, brandOutro: true, watermark: true, fast: true, sound: false },
  vr360: { res: '3840', fps: '30', intro: true, captions: true, pictures: true, picDur: '3', brandIntro: true, safety: true, brandOutro: true, watermark: true, model: true, fast: true, sound: false },
  pdf: { paper: 'a4', autoPictures: true, safety: true, watermark: true },
  docx: { paper: 'a4', autoPictures: true, safety: true, watermark: true },
};

/* ---- Options shown on the export screen --------------------------------------------------------------------------
   k = the option's inner name (do not change), label = the text shown, seg = the choices as [value, text shown],
   need = only shown when that brand item exists, dep = only shown when that other option is on. */
const EX_SCHEMA = {
  mp4: [
    { k: 'res', label: 'Quality', seg: [['480', '480p'], ['1080', '1080p']] },
    { k: 'aspect', label: 'Frame', seg: [['source', 'Original'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1']] },
    { k: 'fps', label: 'Frames per second', seg: [['24', '24'], ['30', '30']] },
    { k: 'intro', label: 'Title card at the start' },
    { k: 'captions', label: 'Step text beside the video' },
    { k: 'pictures', label: 'Show marked-up pictures' },
    { k: 'picDur', label: 'Seconds per picture', seg: [['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']], dep: 'pictures' },
    { k: 'brandIntro', label: 'Brand intro', need: 'intro' },
    { k: 'safety', label: 'Safety instructions', need: 'safety' },
    { k: 'brandOutro', label: 'Closing', need: 'outro' },
    { k: 'watermark', label: 'Logo watermark', need: 'logo' },
    { k: 'fast', label: 'Fast rendering' },
    { k: 'sound', label: 'Add sound (Standard music)' },
  ],
  vr360: [
    { k: 'res', label: 'Quality', seg: [['2880', '2880 × 1440'], ['3840', '3840 × 1920']] },
    { k: 'fps', label: 'Frames per second', seg: [['24', '24'], ['30', '30']] },
    { k: 'intro', label: 'Title card at the start' },
    { k: 'captions', label: 'Step text beside the video' },
    { k: 'pictures', label: 'Show marked-up pictures' },
    { k: 'picDur', label: 'Seconds per picture', seg: [['2', '2'], ['3', '3'], ['4', '4'], ['5', '5']], dep: 'pictures' },
    { k: 'brandIntro', label: 'Brand intro', need: 'intro' },
    { k: 'safety', label: 'Safety instructions', need: 'safety' },
    { k: 'brandOutro', label: 'Closing', need: 'outro' },
    { k: 'watermark', label: 'Logo watermark', need: 'logo' },
    { k: 'model', label: '3D model on a turntable (if the guide has one)' },
    { k: 'fast', label: 'Fast rendering' },
    { k: 'sound', label: 'Add sound (Standard music)' },
  ],
  pdf: [
    { k: 'paper', label: 'Paper', seg: [['a4', 'A4'], ['letter', 'Letter']] },
    { k: 'autoPictures', label: 'Add a frame to steps without pictures' },
    { k: 'safety', label: 'Safety instructions', need: 'safetyText' },
    { k: 'watermark', label: 'Logo on pictures', need: 'logo' },
  ],
  docx: [
    { k: 'paper', label: 'Paper', seg: [['a4', 'A4'], ['letter', 'Letter']] },
    { k: 'autoPictures', label: 'Add a frame to steps without pictures' },
    { k: 'safety', label: 'Safety instructions', need: 'safetyText' },
    { k: 'watermark', label: 'Logo on pictures', need: 'logo' },
  ],
  edit: [],
};

/* ---- Look of the exports (video, PDF, Word): the brand identity -----------------------------------------------
   Colours as #RRGGBB. The app's own colours (orange etc.) are at the top of style.css and are not part of this.
   Brand rules followed by the exports: white for primary information, brown only to show hierarchy (step labels,
   section names), red for hot / danger and the safety notes, blue for cold. No other colours. */
const XT = {
  // the brand colours
  brown: '#996E4E', lightGrey: '#D9D9D6', midGrey: '#75787B', darkGrey: '#53565A', hot: '#DB0812', cold: '#008AC3',
  // video and the dark PDF/Word cover: background, panel, empty picture area, thin lines
  black: '#000000', panel: '#141414', stage: '#1C1C1C', line: '#53565A',
  white: '#FFFFFF', grey1: '#D9D9D6', grey2: '#75787B', grey3: '#53565A',
  // white pages for printing (PDF, Word)
  paper: '#FFFFFF', ink: '#111111', ink2: '#53565A', ink3: '#75787B', rule: '#D9D9D6', wash: '#F2F2F1', stageLight: '#E8E8E6',
  // safety notes: brand red
  caution: '#DB0812', cautionDeep: '#DB0812', cautionBg: '#FCEBEC', cautionInk: '#111111', cautionBgDark: '#1E0A0B',
};

/* ---- Sizes and layout of the exported video (brand sheet) ---------------------------------------------------------
   All sizes in pixels for a 1920 x 1080 video; other sizes are scaled from these. */
const XV = {
  title: 68,        // opening title (64-72), centred
  stepTitle: 40,    // step title (36-42)
  text: 30,         // instruction text (28-32)
  caption: 28,      // labels, captions, speed note (at least 28)
  maxLines: 3,      // at most three lines per text block; longer text ends with …
  side: 96,         // safe margin left and right
  bottom: 72,       // important content at least this far from the bottom (also used at the top)
  panel: 0.30,      // share of the width for the step text; the rest (70 %) shows the machine
};

/* ---- Words used in the exports, English and German --------------------------------------------------------------
   Only change the text between the quotes. Lines like  steps: (n) => …  build a text from a number; change the
   words inside, not the symbols. */
const XSTR = {
  en: {
    lang: 'en', locale: 'en-GB',
    guide: 'Repair guide', step: 'Step', of: 'of',
    steps: (n) => (n === 1 ? '1 step' : `${n} steps`),
    safetyKicker: 'Safety', safety: 'Safety instructions', caution: 'Caution',
    tools: 'Tools and parts', overview: 'All steps', toStep: 'Go to step', intro: 'Before you start',
    page: (i, n) => `Page ${i} of ${n}`,
    fast: (s) => `${s} speed`, slow: (s) => `${s} slow motion`,
    madeBy: 'Made by', created: 'Created', contact: 'Contact', company: 'Company', guideInfo: 'This guide',
    ask: 'Questions about this repair?', rights: (y, c) => `© ${y} ${c}. All rights reserved.`,
    video: 'Video', picture: 'Picture', length: 'Length',
  },
  de: {
    lang: 'de', locale: 'de-DE',
    guide: 'Reparaturanleitung', step: 'Schritt', of: 'von',
    steps: (n) => (n === 1 ? '1 Schritt' : `${n} Schritte`),
    safetyKicker: 'Sicherheit', safety: 'Sicherheitshinweise', caution: 'Achtung',
    tools: 'Werkzeug und Material', overview: 'Alle Schritte', toStep: 'Zum Schritt', intro: 'Bevor Sie beginnen',
    page: (i, n) => `Seite ${i} von ${n}`,
    fast: (s) => `${s} Zeitraffer`, slow: (s) => `${s} Zeitlupe`,
    madeBy: 'Erstellt von', created: 'Erstellt am', contact: 'Kontakt', company: 'Unternehmen', guideInfo: 'Diese Anleitung',
    ask: 'Fragen zu dieser Reparatur?', rights: (y, c) => `© ${y} ${c} - Alle Rechte vorbehalten.`,
    video: 'Video', picture: 'Bild', length: 'Länge',
  },
};
