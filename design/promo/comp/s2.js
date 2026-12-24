// 7.2 to 10.3: the music drops. The light in the middle draws the mark, and the name rises under it.
import { h, words, wordsIn, wordsOut } from './lib.js'; import { mark, wordmark } from './logo.js';
export const from = 7.1, to = 10.4, z = 2, dark = true;
export async function lockup(el, tl, at, o = {}) {
  const { y = 0, W = 500 } = o; const k = W / 224; const box = h(`<div class="abs" style="left:960px;top:${540 + y}px;width:0;height:0"></div>`, el);
  const m = h(`<div style="position:absolute;left:${-75 * k}px;top:${-50 * k}px">${mark(150 * k)}</div>`, box), glow = h(`<div style="position:absolute;left:${-75 * k}px;top:${-50 * k}px;filter:blur(18px);opacity:.9">${mark(150 * k, '#ffb06a', 2.4)}</div>`, box); box.insertBefore(glow, m);
  const row = h(`<div style="position:absolute;left:0;top:${36.5 * k}px;height:${51 * k}px;display:flex;align-items:center;gap:${16 * k}px;transform:translateX(-50%)"><div>${wordmark(W)}</div><div class="rule" style="width:2px;height:${40 * k}px;background:rgba(229,232,219,.42)"></div><div style="overflow:hidden;padding:.1em 0"><div class="hq" style="font-weight:600;font-size:${28 * k}px;line-height:1.1;color:#e5e8db;letter-spacing:.01em">HQ</div></div></div>`, box);
  for (const s of [m, glow]) s.querySelectorAll('path').forEach((p, i) => { const L = p.getTotalLength(); p.style.strokeDasharray = `${L} ${L + 6}`; tl.fromTo(p, { strokeDashoffset: L + .01, opacity: 0 }, { strokeDashoffset: 0, duration: .95, ease: 'power3.inOut' }, at + i * .1).to(p, { opacity: 1, duration: .08, ease: 'none' }, at + i * .1 + .02); });
  tl.fromTo([m, glow], { y: 0, scale: 1.22 }, { y: -38 * k, scale: 1, duration: 1.05, ease: 'expo.inOut' }, at + .32).to(glow, { opacity: .16, duration: 1.1, ease: 'power2.out' }, at + 1.0);
  tl.fromTo(row.querySelectorAll('.wm path'), { y: 74, opacity: 0 }, { y: 0, opacity: 1, duration: .8, ease: 'expo.out', stagger: .045 }, at + .72).fromTo(row.querySelector('.rule'), { scaleY: 0 }, { scaleY: 1, duration: .6, ease: 'expo.out' }, at + 1.08).fromTo(row.querySelector('.hq'), { x: -70 * k / 2, opacity: 0 }, { x: 0, opacity: 1, duration: .75, ease: 'expo.out' }, at + 1.16);
  return { box, m, glow, row };
}
export async function build(el, tl) {
  const flash = h('<div class="fill" style="background:radial-gradient(circle at 50% 50%,rgba(255,236,206,.95) 0%,rgba(255,178,108,.55) 14%,rgba(255,140,70,.16) 34%,rgba(255,140,70,0) 58%);mix-blend-mode:screen"></div>', el); tl.fromTo(flash, { opacity: 0, scale: .5 }, { opacity: 1, scale: 1, duration: .09, ease: 'power2.out' }, 7.14).to(flash, { opacity: 0, scale: 1.7, duration: .95, ease: 'power2.out' }, 7.24);
  const L = await lockup(el, tl, 7.2, { y: -22 });
  const t = words(el, 'The AI workspace for office fit-outs.', { y: 846, size: 54, weight: 400, ls: '-.008em' }); wordsIn(tl, t, 8.42, { stagger: .06, dur: .8, y: 40, blur: 10 }); wordsOut(tl, t, 9.62, { stagger: .02, dur: .34, y: -34 });
  tl.to(L.box, { scale: 1.16, opacity: 0, filter: 'blur(14px)', duration: .5, ease: 'power2.in' }, 9.68);
}
