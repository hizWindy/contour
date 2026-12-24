// 50.36 to 57.6: the last hit. The hilltop from above, offices lit all around it, the name, the line, and who built it.
import { h, css, words, wordsIn, wordsOut, onSeek, clamp, smoother, pad, gsap } from './lib.js'; import { lockup } from './s2.js';
export const from = 50.4, to = 57.61, z = 11, dark = true;
export async function build(el, tl) {
  // Every second picture was drawn after 51.7: the ones between are a mix of their neighbours.
  const A = h('<img class="fill" style="width:1920px;height:1080px">', el), B = h('<img class="fill" style="width:1920px;height:1080px">', el); let la = -1, lb = -1; onSeek(async t => { if (t < from || t > to) return; const f = Math.round(t * 60); let a = f, b = -1; if (f > 3102 && f % 2) { a = f - 1; b = f + 1; } if (a > 3456) a = 3456; if (b > 3456) b = -1; const w = []; if (a !== la) { la = a; A.src = `frames/end/${pad(a)}.png`; w.push(A.decode().catch(() => A.dataset.miss = a)); } if (b > 0) { if (b !== lb) { lb = b; B.src = `frames/end/${pad(b)}.png`; w.push(B.decode().catch(() => B.dataset.miss = b)); } B.style.opacity = .5; } else B.style.opacity = 0; await Promise.all(w); });
  const shade = h('<div class="fill" style="background:radial-gradient(62% 66% at 50% 52%,rgba(9,16,30,.80) 0%,rgba(9,16,30,.62) 46%,rgba(9,16,30,0) 100%)"></div>', el); tl.fromTo(shade, { opacity: 0 }, { opacity: 1, duration: 1.3, ease: 'power2.out' }, 50.55);
  const flash = h('<div class="fill" style="background:radial-gradient(circle at 50% 50%,rgba(255,238,210,.95) 0%,rgba(255,180,112,.6) 20%,rgba(255,140,70,.18) 44%,rgba(255,140,70,0) 68%);mix-blend-mode:screen"></div>', el); tl.fromTo(flash, { opacity: 1, scale: 1.25 }, { opacity: 0, scale: 1.9, duration: 1.0, ease: 'power2.out' }, 50.4);
  await lockup(el, tl, 50.5, { y: -128, W: 560 });
  const t = words(el, 'From first signal to *final_handover.*', { y: 716, size: 72 }); wordsIn(tl, t, 52.2, { stagger: .11, dur: .9, y: 46, blur: 12 });
  const c = words(el, 'Built by Al-khair Pama, AI Engineer', { y: 842, size: 42, weight: 400, ls: '-.002em' }); c.ws.forEach((w, i) => { const name = i === 2 || i === 3; w.style.color = name ? '#ffffff' : 'rgba(244,245,239,.84)'; if (name) w.style.fontWeight = 700; }); wordsIn(tl, c, 53.7, { stagger: .055, dur: .8, y: 26, blur: 8 });
  const n = h('<div class="abs" style="left:0;right:0;top:1006px;text-align:center;font-size:22px;letter-spacing:.012em;color:rgba(229,232,219,.62)">Screens show made-up companies and sample data.</div>', el); tl.fromTo(n, { opacity: 0 }, { opacity: 1, duration: .8, ease: 'none' }, 54.4);
  const end = h('<div class="fill" style="background:#070c16"></div>', el); tl.fromTo(end, { opacity: 0 }, { opacity: 1, duration: .55, ease: 'power1.in' }, 57.04);
}
