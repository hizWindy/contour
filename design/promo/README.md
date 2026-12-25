# The Contour HQ promo video

This folder holds everything that makes the promo: a 58 second film, 1920 by 1080, 60 frames a second, with its own music. The film itself (`PROMO.mp4`) isn't kept here, because of its size.

Every screen in it is the real app. The companies, people and numbers are made up. Don't put real client data in it.

Two shorter films for Al-khair's portfolio are in [folio/](folio/README.md) (44 seconds, each tool in use) and [folio-v2/](folio-v2/README.md) (24 seconds, an overview). They read these files, so don't move or rename them.

## Change something

| To change | Open |
|---|---|
| Words, timing or what a scene shows | `comp/s1.js` to `comp/s11.js`, one file a scene. [STORYBOARD.md](STORYBOARD.md) says which is which |
| The app's screens | `snap.tar.xz`: saved copies of the app's pages, from `master` at `f791a53` (24 Dec 2026). It unpacks to `comp/snap/`. To show a newer screen, save that page's HTML, with its styles inside it, under the same name |
| The 3D landscapes | `height.py`, `blend.py` and `comp/terrain.js` (the hills), `aus.mjs`, `aus.py` and `comp/terrain-aus.js` (Australia) |
| The music | `audio/music.py` |
| The sound effects | `audio/fx.py`. Each one has its moment in seconds |

To look at one moment without drawing the film, unpack the pages (`tar xf snap.tar.xz -C comp`), start the small server (`python3 -m http.server 8090 --directory comp &`), then run `node still.js "[22.95]" look 5`. It saves a still of 22.95 seconds, from scene 5.

## Draw it again

1. Install the tools (Ubuntu): `apt-get install ffmpeg fluidsynth fluid-soundfont-gm sonic-pi-samples`, then `pip install numpy scipy numba mido soundfile pyloudnorm pillow`. It also needs Node with Playwright and its Chromium.
2. Run `./make.sh`. It writes `PROMO.mp4`. The first time takes about 2 hours on 4 cores, most of it the 3D landscapes.
3. After a small change, draw only that part: `./redo.sh "1366 1460"` (pictures 1366 to 1459, so 22.8 to 24.3 seconds: a second is 60 pictures). It then writes `PROMO.mp4` again.
4. Check it: `python3 glitch.py 0 3456` finds missing pictures and one-picture flashes. `python3 contact.py final 0 7 0.24 sheet.png` puts a stretch on one sheet.

## Where the parts come from

- **Music and effects:** written for this film in `audio/`. The sampled sounds are free to use: Sonic Pi's samples (CC0) and the FluidR3 GM sound font (MIT).
- **Map of Australia:** Natural Earth (public domain).
- **Fonts and icons:** Titillium Web and IBM Plex Serif (Open Font License), Lucide icons (ISC), the same as the app.
- **Motion:** GSAP (free under its standard license).
