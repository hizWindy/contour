// The 3D stage: screens stand on the route and share the landscape's camera, so a screen, the line and the ground move as one.
import { h, css, crop, onSeek, gsap } from '../lib.js'; import { camera, BODY } from './cam.js'; import { STOPS, S, K, Y0, RISE, HIT, low, upper, world, mix, clamp, smoother, FLAT, uAt } from './route.js';
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const zk = t => mix(FLAT, 1, smoother((t - RISE) / 1.7));
export const lens = c => 540 / Math.tan(c.fov * Math.PI / 360);
export const project = (c, P, p = lens(c)) => { const d = P.map((v, i) => v - c.pos[i]), z = dot(d, c.F); return { x: 960 + dot(d, c.R) * p / z, y: 540 - dot(d, c.U) * p / z, z, k: p / z }; };
export function matrix(c, P, ax, ay, n, u) { const p = lens(c), d = P.map((v, i) => v - c.pos[i]), col = v => [dot(v, c.R) * u, -dot(v, c.U) * u, -dot(v, c.F) * u, 0]; return `matrix3d(${[...col(ax), ...col(ay), ...col(n), dot(d, c.R), -dot(d, c.U), p - dot(d, c.F), 1].map(v => +v.toFixed(7)).join(',')})`; }
export const spot = (s, t) => mix(s.u, s.v, smoother((t - RISE) / 1.7));       // where a stop sits on the route; from above they are evenly spaced
export const U = .70;                                                         // ground units for one pixel of a screen
export const view = {}; let box;
export function stage(el) { box = h('<div id="view"></div>', el); onSeek(t => { const c = view.c = camera(t); view.t = t; box.style.perspective = lens(c) + 'px'; }); return box; }
// A stop: its frame on the ground, a window for the app's page, and a glow behind it.
export function rig(id, tl, o = {}) { const s = S[id], e = h('<div class="rig"></div>', box), next = STOPS[s.i + 1]?.at ?? 99, prev = STOPS[s.i - 1]?.at ?? 0; const r = { e, s, y: BODY, pose: { lift: 0, k: 1, tilt: 0, o: 1 } };
  r.halo = h('<div class="halo" style="background:linear-gradient(100deg,#6d8df2,#a99bf0 42%,#f5a873);transform:translateZ(-60px)"></div>', e);
  onSeek(t => { const c = view.c, up = smoother((t - RISE - .05 - s.i * .035) / 1.25), late = t > RISE - .2; const seen = late ? t < HIT + .9 : t > prev - .1 && t < next + .55 && (s.i || t > 4.6); if (!seen) { e.style.display = 'none'; return; } const flat = up * Math.PI / 2, q = r.pose, yaw = s.yaw * (1 - up), sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(flat + q.tilt), cp = Math.cos(flat + q.tilt);
    const m = low(spot(s, t)), [x, z] = world(m, zk(t)), P = [x, mix(r.y + q.lift, Y0 + 30, up), z]; const ax = [cy, 0, -sy], n = [sy * cp, sp, cy * cp], ay = [sy * sp, -cp, cy * sp]; const near = project(c, P).z; const a = q.o * (late ? 1 : smoother((near - 520) / 420)); if (a <= .002) { e.style.display = 'none'; return; }
    e.style.display = 'block'; e.style.opacity = a < 1 ? a : ''; e.style.zIndex = Math.round(20000 - near); e.style.transform = matrix(c, P, ax, ay, n, U * q.k * mix(1, o.grow ?? 1.36, up)); r.up = up; r.halo.style.opacity = (view.day > .5 ? .42 : .55) * (1 - up); }); return r; }
export async function win(r, name, prep, o = {}) { const w = await crop(name, r.e, () => ({ x: 0, y: 0, w: 1440, h: 900 }), { radius: 16, bg: '#f4f5ef', prep, page: { h: o.h ?? 900 } }); css(w, { left: -720, top: -450, boxShadow: '0 0 0 1.2px rgba(38,35,27,.16),0 70px 130px -30px rgba(18,24,38,.55)' }); gsap.set(w, { z: 0 }); return w; }
