// 0.0 to 7.2: signals light up over the night landscape, then the camera rises to look straight down.
import { h, css, words, wordsIn, wordsOut, film, onSeek, clamp, smoother, mix } from './lib.js';
import { camera, SIGNALS } from './cam.js'; import { icon } from './icons.js';
export const from = 0, to = 14.42, z = 1, dark = true;
export const project = (c, p, W = 1920, H = 1080) => { const d = p.map((v, i) => v - c.pos[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], k = dot(d, c.F), t = Math.tan(c.fov * Math.PI / 360); return { x: W / 2 + dot(d, c.R) / (k * t) * H / 2, y: H / 2 - dot(d, c.U) / (k * t) * H / 2 }; };
const LV = [9, 2, 3, 10], CHIP = [['calendar-clock', 'Lease ends in 2028', 104], ['users', 'Hiring 120 people', 108], ['trophy', 'Won a new contract', 104], ['git-merge', 'Merging two offices', 92]];
export async function build(el, tl) {
  const img = h('<img class="fill" style="width:1920px;height:1080px">', el); film(img, 'land', 0, 14.45);
  const shade = h('<div class="fill" style="background:linear-gradient(180deg,rgba(6,12,24,.30) 0%,rgba(6,12,24,0) 30%,rgba(6,12,24,0) 52%,rgba(6,12,24,.72) 100%)"></div>', el);
  tl.fromTo(shade, { opacity: 1 }, { opacity: 0, duration: 1.6, ease: 'power2.inOut' }, 4.3);
  // The signals' labels follow their lights.
  CHIP.forEach(([ic, text, L], i) => { const g = h(`<div class="abs" style="left:0;top:0;width:0;height:0"><div class="ln" style="position:absolute;left:-1px;bottom:0;width:2px;height:${L}px;background:linear-gradient(0deg,rgba(255,176,112,.0),rgba(255,190,130,.95) 45%,rgba(255,214,176,.75));transform-origin:50% 100%"></div>
      <div class="ch" style="position:absolute;left:0;bottom:${L}px;transform:translateX(-50%);display:flex;align-items:center;gap:14px;height:62px;padding:0 26px 0 20px;border-radius:14px;white-space:nowrap;font-weight:600;font-size:29px;letter-spacing:-.005em;color:#f7f6f0;background:linear-gradient(180deg,rgba(38,54,82,.82),rgba(20,31,51,.86));border:1px solid rgba(255,214,176,.34);box-shadow:0 18px 44px rgba(3,8,18,.5),inset 0 1px 0 rgba(255,255,255,.14)"><span style="color:#ffb67c">${icon(ic, 30, 2)}</span>${text}</div></div>`, el);
    const at = SIGNALS[i].at + .12, line = g.querySelector('.ln'), chip = g.querySelector('.ch'), out = 4.98 + [.10, 0, .16, .46][i];
    tl.fromTo(line, { scaleY: 0 }, { scaleY: 1, duration: .45, ease: 'power3.out' }, at).fromTo(chip, { opacity: 0, y: 26, scale: .82, xPercent: -50, x: 0 }, { opacity: 1, y: 0, scale: 1, duration: .6, ease: 'back.out(1.7)' }, at + .13).fromTo(chip, { filter: 'blur(10px)' }, { filter: 'blur(0px)', duration: .4, ease: 'power2.out' }, at + .13)
      .to(chip, { opacity: 0, y: 22, scale: .86, filter: 'blur(10px)', duration: .34, ease: 'power2.in' }, out).to(line, { scaleY: 0, duration: .32, ease: 'power2.in' }, out + .12);
    onSeek(t => { if (t < at - .1 || t > 6.4) { g.style.visibility = 'hidden'; return; } g.style.visibility = 'visible'; const s = SIGNALS[i], p = project(camera(t), [s.x, LV[i] * 34, s.z]); g.style.transform = `translate(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px)`; }); });
  const a = words(el, 'Every office move starts with a signal.', { y: 884, size: 92 }); const w = a.ws.at(-1); css(w, { color: '#ffc08c', textShadow: '0 0 46px rgba(255,140,60,.55)' });
  wordsIn(tl, a, .42, { stagger: .1, dur: 1.05, y: 56 }); wordsOut(tl, a, 4.0);
  const b = words(el, 'What if you saw it *first?*', { y: 540, size: 124 }); b.ws.forEach(x => x.style.textShadow = x.classList.contains('g') ? 'none' : '0 4px 50px rgba(8,16,32,.6)'); wordsIn(tl, b, 4.98, { stagger: .075, dur: .9, y: 80 }); wordsOut(tl, b, 6.52, { stagger: .03, dur: .38 });
  const black = h('<div class="fill" style="background:#060b14"></div>', el); tl.fromTo(black, { opacity: 1 }, { opacity: 0, duration: 1.5, ease: 'power1.inOut' }, 0.05);
}
