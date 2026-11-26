# Fixframe – repair guides from video (version 2.5.0)

Fixframe turns repair videos into a step-by-step guide, right on the phone or laptop:

1. **Turn** a video recorded upside down or sideways: the round-arrow button at the bottom right of the player turns it
   90° clockwise per tap (also in the video's details: tap its chip under the player, then *Turn 90° clockwise*).
   The video file is not changed; the turn is used in the player, the film strip, new pictures and every export.
   Pictures taken before turning stay as they were taken.
2. **Cut** one or more videos into steps (Split here / Set start / Set end, or drag the handles on the timeline)
   and speed up slow parts (½× to 16×).
3. **Capture** frames and mark them up with arrows, info boxes with a thin connecting line, circles, frames and numbers.
4. **Export** an MP4 video (480p or 1080p, optional Standard music), a PDF or a Word file (.docx), all in the brand look.
5. **Hand over**: create an edit file and send it with the video so someone else can continue editing.
6. **Watch in VR**: the orange **VR** button on the player opens the guide in a virtual room (see "VR mode").

**Privacy:** Your videos and project data are processed locally in this browser. Fixframe does not upload them to
its server. Files leave the app only when you choose to save, download, export or share them.
After the first visit the app works without a connection. It contacts only the website it is published on, and only
to download itself the first time and when you tap **Settings → Check for updates**. The browser itself may still
look at the small file `sw.js` now and then (web apps cannot switch this off); Fixframe makes sure such a look downloads
and installs nothing. Details for a technical review: **`SECURITY.md`**.

**Reading the code:** start with **`CODE-GUIDE.md`**. The files on GitHub are the app itself, in readable form, with no
build step: the screens in `index.html`, the look in `style.css`, the behaviour in the `.js` files (one file per job,
each starting with a plain-language explanation), and everything you are likely to change in `settings.js`.

## Put it on GitHub Pages

1. Create a repository on GitHub, for example `fixframe`.
2. Upload **all files** of this package to the repository root (no sub-folders): *Add file → Upload files*, choose all
   files at once (Ctrl+A / Cmd+A in the file window), *Commit changes*.
3. **Settings → Pages → Build and deployment → Deploy from a branch**, branch `main`, folder `/ (root)`, Save.
4. After a minute the app is live at `https://<your-user>.github.io/fixframe/`.

Coming from a version before 2.0: delete `access.json` and the folder `owner` from the repository; invitation codes
are gone (see "Changes in 2.0.0").

## Install on the phone

- **iPhone (Safari):** open the address, tap **Share → Add to Home Screen**, start Fixframe from the icon. The installed
  app keeps its own guides, separate from Safari.
- **Android (Chrome):** open the address, then **⋮ → Install app**.
- **Laptop (Chrome or Edge):** open the address; the install icon is at the right end of the address bar. Wide windows
  get a desktop layout. Video files and edit files can be dropped onto the start screen.

## Releasing an update

1. Change the version in **two places** and keep them identical: `settings.js` (`APP_VERSION`) and `sw.js` (`VERSION`).
2. Upload the changed files. A new code file must also be added to the scripts at the end of `index.html` and to the
   file list in `sw.js`.
3. On each device: **Settings → Check for updates → Install update**. Nothing updates by itself. Guides are kept.

## Export

- **Video (MP4):** 480p or 1080p; frame original, 16:9, 9:16 or 1:1; 24 or 30 frames per second. Title card,
  step text beside the video, marked-up pictures, brand intro, safety, closing and logo can be switched on or off.
  Parts always fade into each other.
- **Add sound (Standard music):** after the video is made, music is laid under it, following the parts of the guide
  (presentation, safety with a soft tone at its start, steps, closing) and fading out at the end. The picture is not
  changed. The four music files (`snd-*.m4a`) come with the app; mixing happens on the device. Needs a browser that can
  write sound (current Chrome/Edge, recent Safari); otherwise the video is made without sound and a message says so.
- **PDF and Word:** white printable pages in the brand colours, dark cover; A4 or Letter.
- **Edit file:** see "Hand over".

## Brand look of the exports

Followed in videos, PDFs and Word files (the app's own screens keep their orange look):
16:9, 1920 × 1080 as standard; black background; white text; brown `#996E4E` only to show hierarchy; greys
`#D9D9D6`, `#75787B`, `#53565A`; red `#DB0812` for hot and safety; blue `#008AC3` for cold. Font Noto Sans
SemiCondensed (title 68 px, step title 40 px, instructions 30 px, labels at least 28 px; max. three lines per block);
96 px margin left and right, 72 px at the bottom; the step text takes 30 % of the width, the machine 70 %, and nothing
is drawn over the machine. All values are in `settings.js` (`XT` colours, `XV` sizes).

The font files are `fx-font-regular.ttf` and `fx-font-bold.ttf` (Noto Sans SemiCondensed Regular and SemiBold, Latin
characters; a few symbols taken from Inter). Licences: `Noto-OFL.txt`, `Inter-OFL.txt`. A different brand font can be
loaded in Brand settings.

## Brand & safety (Settings → Open brand settings)

Logo watermark; brand intro, safety instructions (text and/or a video or picture) and closing, stored once and used in
every guide; language of the exports (English or Deutsch); company name, claim, contact and address for covers and
footers. Pictures can be JPEG, PNG, WebP, AVIF, GIF, BMP, SVG, TIFF, and HEIC where the browser reads it.

## Hand over a guide (edit file)

The edit file is a small `.fixframe.json` file. It does not contain the full video. It contains project information and
a small preview image for each source video. Project information means: the videos it uses (name, size, length), every
step (video, start, end, speed, title, instructions, caution), the pictures (time in the video, caption, markup),
guide info, export settings, the name of who made it and the hand-over history.

- **Send:** in the editor, **Export → Edit file**. The result screen lists the videos to send along. Send the edit file
  and the video file(s) any way you like.
- **Receive:** start screen → **Open an edit file**, then pick each video it lists.
- **Send back:** if the guide is already on the phone, choose **Update the guide on this phone** or **Keep both**.

## Old videos (3GP, AVI, Motion JPEG)

Videos of older phones and cameras are converted on the device into MP4 (H.264) when added; the original file is not
changed and nothing is uploaded. Supported: H.263 / MPEG-4 Part 2 in 3GP, MP4, MOV, AVI (Simple Profile), and Motion
JPEG in AVI or MOV. Others get a message naming the reason.

## Reset

**Settings → Delete all guides and reset** removes every guide, video and picture, your name and brand settings, and
the offline copy of the app.

## VR mode

The orange **VR** button on the player plays the guide, from the selected step to the end, in a virtual room:
the video on a big screen, the current step below it (number, title, instructions, caution in red, a progress
line), all steps on the left and the step's marked-up pictures on the right. Steps, speeds, several videos and
turned videos play exactly as in the player.

- **Look around:** move the phone (or drag; mouse on a laptop). Buttons: previous step, play/pause, next step.
- **VR viewer:** a phone in a Cardboard-style headset, side by side for both eyes. Turn the phone sideways; tap the
  screen (the viewer's button) for the next step.
- **Headset:** appears only in browsers with WebXR (for example the Meta Quest browser). Trigger: next step,
  grip: previous step.
- iPhone asks once for permission to use motion. **Leave VR** with the × at the top left, or Esc on a laptop.

**Camera** (top bar) shows the phone's back camera live on a screen low in front of you, below the step text, like
looking down at your hands on a workbench. With the phone in a VR viewer you can then see the machine and your hands
while the guide plays. The picture is only shown, never recorded, saved or sent; the camera switches off when you tap
**Camera** again or leave VR. The browser asks once for permission. Headset browsers (e.g. Meta Quest) usually do not
give websites a camera, so there the button reports that no camera was found.

If the guide has a 3D model (see below), it stands on a turntable to the right, below the screen, and turns
slowly. The **3D model** button at the top brings it up close (the rest of the room dims); drag to turn it, tap
**3D model** again to put it back.

Like everything else in Fixframe, VR mode runs on the device and loads or sends nothing.

## VR video (360°) for YouTube and headsets

**Export → VR video (360°)** makes the same guide video as *Video (MP4)* (title card, steps with their text, pictures,
safety, closing, logo, optional music) and places it on a big screen in a 360° room: all steps on the left with the
current one highlighted, the step's marked-up pictures on the right, and the 3D model (if the guide has one) turning on
a turntable below the screen. The file is a normal MP4 (H.264) with the 360° marker inside, so no extra tool is needed:

- **YouTube:** upload it as usual. After processing it plays as 360° in the YouTube app (move the phone), the YouTube
  VR app on headsets, and in the browser (drag). Until processing has finished it may look flat and stretched.
- **Headset without internet:** copy the file to the headset and open it in a VR video player (for example Meta Quest
  TV or Skybox). The file name ends in `_360`, which most players use to open it as 360° by themselves.

Quality: 2880 × 1440 or 3840 × 1920 (YouTube recommends even more, but phones cannot make larger videos). 3840 needs a
device whose video encoder supports 4K (recent iPhones, Chrome or Edge on a laptop); otherwise choose 2880. Rendering
a 360° video takes several times longer than a normal MP4: keep Fixframe open and in front until it is finished.

## 3D model (STL)

**Guide info → 3D model → Add 3D model (STL)** adds a model of the machine or part, for example exported from CAD.
The preview turns by itself; drag it to turn it. STL files have no units and no colours, so Fixframe shows the model
at a fixed size, in light grey. It guesses which side is up (the shortest side); if the model lies on its side, tap
**Turn model** until it stands right. Very detailed models (over 400,000 triangles) are shown with less detail so
phones stay smooth; the file itself is kept as it is.

The STL file is kept in this browser's storage with the guide, like the videos, and is deleted with the guide. It is
not part of edit files: send it along like the videos and add it again on the other device.

## Changes in 2.5.0

- New: Camera button in VR mode: the live back camera on a screen inside VR (only shown, never recorded or sent).
- On narrow phones the VR buttons Camera and 3D model show only their icons, so all buttons fit.

## Changes in 2.4.0

- New: Export → VR video (360°), with the 360° marker for YouTube and headsets; file `vr-export.js`. The MP4 writer
  (`mp4-writer.js`) can now write that marker.

## Changes in 2.3.0

- New: 3D model (STL) per guide, with a preview under Guide info and a turntable in VR mode; file `model-3d.js`.

## Changes in 2.2.0

- New: VR mode (button on the player), file `vr-mode.js`.
- Fixed: a missing bracket in `style.css` made the waiting animation of the video export lose its look on laptops
  and phones held sideways.

## Changes in 2.1.0

- Turn a video 90° per tap (player button and video details); kept in the guide and in edit files.

## Changes in 2.0.0

- Removed: invitation and unlock codes (`access.json`, owner tool) – the app no longer reads anything from the website
  after installation; QR-code transfer of edit data (and with it the camera access); 720p; the short pause at the start
  of each step; the fade switch (fades are always on); the sound styles Jazz and Lo-fi, sound packs and the step tone.
- Added: a Content Security Policy in `index.html` that lets the page load only its own files and send nothing
  elsewhere; `SECURITY.md` for a technical review; leftovers of earlier versions (unused code, icons) removed.

## Good to know

- MP4 export uses the device's video encoder (iOS 16.4+, current Chrome/Edge). Frames are decoded in order (WebCodecs);
  before that is used for a video, two of its pictures are compared with the browser's own player. **Fast rendering**
  on the export screen switches this off.
- Keep Fixframe open and in front until an export finishes; browsers slow down background tabs.
- Fixframe keeps its own copy of each video in the browser's storage. Delete guides you no longer need to free space.
- Keyboard shortcuts on a computer: Space play/pause, ←/→ one frame (Shift: one second), S split, I start, O end, P picture.
