// Small fixes to the saved pages, so every screen tells the same made-up story as of Tuesday 8 December 2026.
import { find, rect, hide, retext, up } from '../lib.js'; import { demoClean } from '../s3.js'; export { demoClean };
export const all = (d, s) => [...d.querySelectorAll(s)];
export const leaf = (d, t, to) => all(d, 'span,p,div,a,dd,h1,h2,h3,button,time').filter(e => !e.children.length && e.textContent.trim() === t).forEach(e => { e.textContent = to; });
// The side menu with its groups closed, so all ten tools show at once.
export const closed = d => { all(d, '[data-slot=collapsible-content]').filter(e => e.querySelector('[data-sidebar=menu-sub]')).forEach(e => { e.style.display = 'none'; const g = e.closest('[data-slot=collapsible]') ?? e.parentElement; g.dataset.state = 'closed'; [g, ...all(g, '[data-state=open]')].forEach(x => { x.dataset.state = 'closed'; }); }); };
export const quiet = d => { hide(all(d, '[data-slot=demo-band]')); demoClean(d); all(d, 'nav *, aside *, [data-sidebar] *').filter(e => /^To be developed/.test(e.textContent.trim()) && e.textContent.trim().length < 20).forEach(e => { e.style.display = 'none'; }); hide(all(d, '[role=status],[data-sonner-toaster],section[aria-label*=otification]')); };
