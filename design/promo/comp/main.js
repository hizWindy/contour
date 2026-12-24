// The whole film as one timeline. window.seek(seconds) draws any moment exactly the same way each time.
import { gsap, seeks } from './lib.js';
gsap.registerPlugin(window.CustomEase); gsap.ticker.lagSmoothing(0); gsap.config({ force3D: false });
const only = new URLSearchParams(location.search).get('only')?.split(',').map(Number);
const list = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].filter(n => !only || only.includes(n)); const stage = document.getElementById('stage'), tl = gsap.timeline({ paused: true }), scenes = [];
for (const n of list) { let m; try { m = await import(`./s${n}.js`); } catch (e) { if (!String(e).includes('Failed to fetch')) throw e; continue; }
  const el = document.createElement('section'); el.className = 'scene' + (m.dark ? ' dark' : ''); el.id = 's' + n; el.style.zIndex = m.z ?? n; el.style.display = 'block'; stage.append(el); await m.build(el, tl); scenes.push({ el, from: m.from, to: m.to }); }
await document.fonts.ready;
window.seek = async t => { for (const s of scenes) s.el.style.display = t >= s.from && t < s.to ? 'block' : 'none'; tl.seek(t, false); await Promise.all(seeks.map(f => f(t))); };
window.film = { tl, scenes, end: 57.6 }; await window.seek(+(new URLSearchParams(location.search).get('t') || 0)); window.ready = true;
