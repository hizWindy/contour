// Helpers for the film: words that rise and leave, real app screens as live pieces, and small maths.
export const gsap = window.gsap;
export { mix, clamp, smoother } from './cam.js';
export const h = (html, parent) => { const t = document.createElement('template'); t.innerHTML = html.trim(); const e = t.content.firstElementChild; if (parent) parent.append(e); return e; };
export const css = (e, o) => { Object.assign(e.style, Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' && !['opacity', 'zIndex', 'lineHeight', 'fontWeight', 'scale'].includes(k) ? v + 'px' : v]))); return e; };
// A line of words. *word* gets the gradient; | breaks the line.
export function words(parent, text, o = {}) {
  const { x = 960, y = 540, size = 96, align = 'center', color, weight, ls } = o; const el = h('<div class="t"></div>', parent);
  text.split('|').forEach((line, i) => { const row = h('<div></div>', el); if (align !== 'center') row.style.textAlign = align; else row.style.textAlign = 'center';
    line.trim().split(' ').forEach((w, j) => { if (j) h('<span class="s"></span>', row); const g = /^\*.*\*[.,?]?$/.test(w); h(`<span class="w${g ? ' g' : ''}">${w.replace(/\*/g, '').replace(/_/g, '\u00a0')}</span>`, row); }); });
  css(el, { left: x, top: y, fontSize: size }); if (color) el.style.color = color; if (weight) el.style.fontWeight = weight; if (ls) el.style.letterSpacing = ls;
  el.style.transform = align === 'center' ? 'translate(-50%,-50%)' : align === 'right' ? 'translate(-100%,-50%)' : 'translate(0,-50%)'; el.ws = [...el.querySelectorAll('.w')]; return el;
}
export function wordsIn(tl, el, at, o = {}) { const { stagger = .075, dur = .85, y = 70, blur = 16, ease = 'expo.out' } = o;
  tl.set(el, { visibility: 'visible' }, 0); tl.fromTo(el.ws, { y, opacity: 0, filter: `blur(${blur}px)`, rotateX: -28 }, { y: 0, opacity: 1, filter: 'blur(0px)', rotateX: 0, duration: dur, ease, stagger, immediateRender: true }, at); return tl; }
export function wordsOut(tl, el, at, o = {}) { const { stagger = .035, dur = .42, y = -56, blur = 14, ease = 'power3.in' } = o; tl.to(el.ws, { y, opacity: 0, filter: `blur(${blur}px)`, duration: dur, ease, stagger }, at); return tl; }
// Pages of the app, live.
const meta = {}; export async function page(name, parent, o = {}) { const m = meta[name] ??= await (await fetch(`snap/${name}.json`)).json(); const w = o.w ?? m.w, hh = o.h ?? m.h;
  const f = document.createElement('iframe'); css(f, { width: w, height: hh }); f.src = `snap/${name}.html`; const done = new Promise(r => f.onload = r); parent.append(f); await done; await f.contentDocument.fonts.ready; f.doc = f.contentDocument; f.w = w; f.h = hh; return f; }
// Find by text: the smallest element whose own words match.
export const find = (doc, text, sel = '*') => { const all = [...doc.querySelectorAll(sel)].filter(e => e.textContent.includes(text)); return all.sort((a, b) => a.textContent.length - b.textContent.length || b.compareDocumentPosition(a) - 3)[0]; };
export const up = (e, test) => { while (e && !test(e)) e = e.parentElement; return e; };
export const rect = e => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; };
// A window onto one part of a page. `box` is {x,y,w,h} in the page, or an element in it.
export async function crop(name, parent, pick, o = {}) { const el = h('<div class="crop"></div>', parent); const mt = meta[name] ??= await (await fetch(`snap/${name}.json`)).json(); const f = await page(name, el, o.page ?? { h: Math.max(mt.sw, mt.h) }); if (o.prep) o.prep(f.doc, f); const target = pick(f.doc); const b = target.nodeType ? rect(target) : target; const p = o.pad ?? 0;
  css(el, { width: b.w + 2 * p, height: b.h + 2 * p, borderRadius: o.radius ?? 10 }); css(f, { left: -b.x + p, top: -b.y + p }); el.frame = f; el.doc = f.doc; el.box = b; if (o.bg) el.style.background = o.bg; return el; }
export const hide = (...els) => els.flat().forEach(e => e && (e.style.display = 'none'));
export const count = (tl, el, from, to, at, dur, fmt = v => String(Math.round(v)), ease = 'power2.out') => { const s = { v: from }; tl.fromTo(s, { v: from }, { v: to, duration: dur, ease, immediateRender: true, onUpdate() { el.textContent = fmt(s.v); } }, at); el.textContent = fmt(from); };
export const seeks = []; export const onSeek = f => seeks.push(f);
export const pad = (n, k = 5) => String(n).padStart(k, '0');
// A set of numbered pictures played as film.
export function film(img, dir, from, to, step = 1, fps = 60, offset = 0) { let last = -1; if (dir === 'land' && new URLSearchParams(location.search).get('draft')) step = 3; onSeek(t => { if (t < from || t > to) return; const f = Math.round((t - offset) * fps / step) * step; if (f === last) return; last = f; img.src = `frames/${dir}/${pad(f)}.png`; return img.decode().catch(() => { img.dataset.miss = f; }); }); }
// Swap words inside a saved page: [['old', 'new'], ...], in its text and its boxes.
export const retext = (root, pairs) => { const w = (root.ownerDocument ?? root).createTreeWalker(root.body ?? root, 4); const all = []; while (w.nextNode()) all.push(w.currentNode); all.forEach(n => { let s = n.data; pairs.forEach(([a, b]) => { s = s.replaceAll(a, b).replaceAll(a.replace(/ /g, '\u00a0'), b); }); if (s !== n.data) n.data = s; }); (root.querySelectorAll ? [...root.querySelectorAll('input,textarea')] : []).forEach(e => pairs.forEach(([a, b]) => { if (e.value.includes(a)) e.value = e.value.replaceAll(a, b); })); };
