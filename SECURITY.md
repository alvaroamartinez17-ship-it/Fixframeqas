# Fixframe 2.5.0 – notes for a security review

**Claim to check:** Fixframe processes everything on the device. Videos, pictures, texts and exports never leave the
device unless the user saves or shares a file. After installation the app makes no network requests of its own
except when the user taps *Check for updates*.

The app is a static web app (PWA) published on GitHub Pages: HTML, CSS and plain JavaScript (no framework, no
libraries, no build step, no minified code, no WebAssembly, no `eval`). What is in the repository is exactly what runs.
Start reading at `index.html` (scripts listed at the end, in load order) and `CODE-GUIDE.md` (what each file does).

## 1. Network: what the app loads and sends

| When | Request | Code |
| --- | --- | --- |
| First visit | GET of the app's own files (list `ASSETS` in `sw.js`), stored in the offline copy (Cache Storage) | `sw.js` install |
| Every start afterwards | none: the page and all files come from the offline copy | `sw.js` fetch handler |
| User taps *Settings → Check for updates* | GET `sw.js`; if its version changed, GET of the app's files again | `updates.js`, `sw.js` |
| Browser's own update check (cannot be switched off for web apps) | GET `sw.js` only; the new version refuses to install unless the user asked for it within the last 10 minutes | `sw.js` `installAllowed()` |
| Sample guide (first start), card picture, export font, music for *Add sound* | GET of the app's own files `sample.mp4`, `step-bg.jpg`, `fx-font-*.ttf`, `snd-*.m4a` – answered from the offline copy | `sample-guide.js`, `brand-settings.js`, `export-font.js`, `sound-export.js` |

There are **no** requests to any other address, **no** POST/PUT requests, no analytics, no cookies, no fonts or
scripts from a CDN, no third-party code. Every `fetch(` in the code is listed above; the remaining ones read `blob:`
addresses (files made on the device, e.g. `video-render.js`).

**Enforced by the browser:** `index.html` sets a Content Security Policy:

```
default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; media-src 'self' blob: data:;
font-src 'self' blob: data:; connect-src 'self' blob: data:; worker-src 'self'; manifest-src 'self';
base-uri 'none'; form-action 'none'; object-src 'none'
```

So even a mistake in the code could not load or send anything to another site: `connect-src 'self'` limits fetch to the
app's own address, there are no inline scripts or styles, and forms are disabled. (A policy in a `<meta>` tag cannot set
`frame-ancestors`; GitHub Pages does not allow custom headers.) `<meta name="referrer" content="no-referrer">` is set
too.

## 2. Where data is kept (all on the device)

| Storage | Name | Content |
| --- | --- | --- |
| IndexedDB | database `fixframe`, stores `projects` and `blobs` | guides; copies of the user's videos; brand settings (`cfg:brand`); user name (`cfg:app`). Code: `storage.js` |
| Cache Storage | `fixframe-<version>`, `fixframe-flags` | the offline copy of the app; a short-lived "update requested" flag |
| localStorage | `ff-sample` | "sample guide was created" flag |

Versions before 2.0 kept invitation data under `cfg:access`; 2.0 deletes it at start (`start.js`).
*Settings → Delete all guides and reset* deletes all of the above (`start-screen.js`, `wipeEverything`).

## 3. How files leave the device (only by the user)

- **Save:** a download link for a file made in the browser (`hand-over.js`, `saveFile`).
- **Share:** the system share sheet (`navigator.share`) with the file; the user picks the target app.
- **Edit file:** a JSON file the user saves or shares; its content is described in `README.md` and built in
  `edit-file.js` (`buildEditFile`). It contains no video, only project information and small preview pictures.

## 4. Device permissions

None are requested when the app starts: no camera, microphone, location, notifications, contacts or clipboard.
**Camera (only in VR mode, only after the user taps Camera):** `vr-mode.js` asks for the back camera
(`getUserMedia`, video only, no microphone) and draws the live picture on a screen inside VR. Frames are only drawn:
not recorded, stored or sent. The camera is stopped when the user taps Camera again or leaves VR mode.
**VR mode** (`vr-mode.js`, only after the user taps **VR**) reads the motion sensors (`deviceorientation`; iPhone shows its
own permission prompt) and, in the Headset mode, starts a WebXR session. Both stay on the device; VR mode makes no network
requests and draws only the guide's own video and pictures. It may also ask for fullscreen and a landscape lock.
**VR video (360°)** (`vr-export.js`) renders on the device with WebGL and the same video encoder as the MP4 export;
like every export, the file leaves the device only when the user saves or shares it.
**3D models** (`model-3d.js`) come in only through the file picker (an STL file), are read on the device and stored in
IndexedDB under `m:<id>` like videos, deleted with the guide, and never uploaded or put into edit files. The app asks the browser to
keep its storage (`navigator.storage.persist`, no prompt on most browsers) and keeps the screen on during an export
(`navigator.wakeLock`). Files come in only through the file picker or drag and drop.

## 5. Input from outside: files

Videos, pictures and edit files are opened only after the user picks them. They are parsed in JavaScript
(`video-files.js`, `fast-video-reader.js`, `old-video-converter.js`, `pictures.js`, `edit-file.js`) or by the browser's
own decoders. Text from edit files is put on screen with `textContent`, never as HTML; export options from an edit file
are checked against the allowed values (`sanitizeExportOptions` in `edit-file.js`). The only `innerHTML` uses insert the
fixed icon drawings of `icons.js`.

## 6. Test hooks

`window.__ff`, `window.__ffLastExport`, `__ffNoFastFrames`, `__ffForceRecorder`, `__ffFastTest`, `__ffLog` exist for the
automatic tests (they read state or switch a code path). They stay inside the page and send nothing.

## 7. How this was checked

An automatic check (`security-check.py`, handed over with this package, not part of the app) records every request
of a full session – start,
new guide from a video, cutting, a marked-up picture, export of MP4 with sound, PDF, Word and edit file, settings – and
then repeats the whole session with the network switched off. Result for 2.1.0: only GET requests to the app's own
files, all served from the offline copy; the offline session works completely; no policy violations. The project's other automatic
tests (16 in all) also fail on any request to another address or any policy violation.

Run it yourself: `pip install playwright && playwright install chromium`, then
`python3 security-check.py <folder with the app files> <any short .mp4 video>`.

## 8. What is not covered

- The hosting (GitHub Pages) sees the IP address of a device when it downloads the app or checks for updates, as any
  web server does.
- The browser itself (updates, safe-browsing checks, sync of the user's browser profile) is outside the app.
- Whatever the user does with a saved or shared file.
