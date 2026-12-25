// The office, moment by moment. Units: a screen is 480 wide; the site is flat at height G. x runs right, y up, z toward us; the front of the office is z = 0.
import { mix, clamp, smoother } from '../cam.js'; export { mix, clamp, smoother };
export const T = { HOME: 2.4, FIND: 4.8, WIN: 7.2, RUN: 9.6, ROOF: 12.0, TEAM: 14.4, CLIMB: 16.2, HIT: 19.2, END: 24.0 };
export const G = 102, W = 480, H = 300, P = 520, F = 340, PL = 14, X1 = 790, Z1 = -1100, MID = -540;
const rad = Math.PI / 180, out = (x, p = 3) => 1 - (1 - clamp(x)) ** p, back = (x, c = .8) => { x = clamp(x) - 1; return 1 + (c + 1) * x * x * x + c * x * x; };
export const PAGES = ['companies', 'research', 'listen', 'company', 'calendar', 'opsdemo', 'reporting', 'minutes'], HERO = 20, PHONE = 21;
const id = n => n === 'home' ? HERO : PAGES.indexOf(n), S = [T.FIND, T.WIN, T.RUN];
// Every wall: its floor, its side, its place, its page, and when it stands up.
export const WALLS = [
  ...[['companies', -1, .06], ['home', 0, 0], ['research', 1, .24]].map(([p, b, d]) => ({ f: 0, b, p, at: p === 'home' ? T.HOME : T.FIND + d })),
  ...[['listen', -1, .30], ['company', 0, .15], ['calendar', 1, .45]].map(([p, b, d]) => ({ f: 1, b, p, at: T.WIN + d })),
  ...[['opsdemo', -1, .30], ['reporting', 0, .15], ['minutes', 1, .45]].map(([p, b, d]) => ({ f: 2, b, p, at: T.RUN + d })),
  ...[['calendar', 0, 0, .50], ['reporting', 1, 0, .62], ['minutes', 0, 1, .66], ['companies', 1, 1, .78], ['company', 0, 2, .66], ['research', 1, 2, .78]].map(([p, b, f, d]) => ({ f, b, p, side: 1, at: S[f] + d }))].map(w => ({ ...w, tex: id(w.p), dur: w.p === 'home' ? .85 : .72 }));
const yFloor = f => G + PL + 8 + f * F, slabY = i => i ? G + PL + 316 + (i - 1) * F : G;
const flash = (t, at, d = .3) => t < at ? 0 : Math.exp(-(t - at) / d);
const ROOF = .80; export const roofUp = t => { const a = t - T.ROOF; if (a < 0) { const x = clamp(-a / ROOF); return 1500 * x ** 2.1; } return a < .5 ? 13 * Math.sin(Math.min(1, a / .17) * Math.PI) * (a < .17 ? 1 : 0) : 0; };
export function objects(t) {
  const quads = [], boxes = [], lights = [];
  // Slabs: the site's own floor, two floors, the roof. Each runs out from the middle.
  [[0, T.HOME - .06], [1, T.WIN], [2, T.RUN], [3, T.ROOF]].forEach(([i, at]) => { const e = i === 3 ? (t > at - ROOF ? 1 : 0) : i ? out((t - at + .12) / .62, 4) : out((t - at) / .5, 3); if (e <= .004) return; const y = slabY(i) + (i === 3 ? roofUp(t) : 0), h = i === 0 ? PL * e : i === 3 ? 46 : 24, w = (i === 3 ? 822 : 812) * (i ? e : 1) + (i ? 0 : 20); boxes.push({ a: [-w, y, Z1 - 12], b: [w, y + h, i ? 28 : 44], m: i === 0 ? 3 : i === 3 ? 2 : 1, k: 1 + 1.9 * flash(t, at) + (i < 3 ? .9 : 0) * flash(t, T.ROOF) }); });
  // Columns and the two closed sides grow with their floors.
  let top = 0; S.forEach((s, f) => { const e = out((t - s - .02) / .5, 3); if (e > 0) top = f * F + 316 * e; });
  if (top > 0) { const y0 = G + PL, y1 = y0 + top; for (const x of [-780, -260, 260, 780]) boxes.push({ a: [x - 7, y0, -16], b: [x + 7, y1, -2], m: 4, k: 1 }); for (const z of [-550, -1090]) boxes.push({ a: [X1 - 14, y0, z - 7], b: [X1, y1, z + 7], m: 4, k: 1 }); boxes.push({ a: [-X1, y0, Z1 - 4], b: [X1, y1, Z1], m: 4, k: 1 }, { a: [-X1 - 4, y0, Z1], b: [-X1, y1, -20], m: 4, k: 1 }); }
  // Walls: they light up lying on the floor, then stand up.
  const full = {};
  for (const w of WALLS) { const on = w.at - (w.p === 'home' ? .10 : .16); if (t < on) continue; const a = 90 * rad * back((t - w.at) / w.dur, w.p === 'home' ? .5 : .75), s = Math.sin(a), c = Math.cos(a), y = yFloor(w.f) + (w.side ? 3 : 0), lit = clamp((t - on) / .2) * (1 + .5 * Math.exp(-(t - on) / .12) * clamp((t - on) / .1)); let o, u, v;
    if (w.side) { const z = -50 - w.b * P; o = [X1, y, z]; u = [0, 0, -W]; v = [-H * c, H * s, 0]; } else { o = [w.b * P - W / 2, y, 0]; u = [W, 0, 0]; v = [0, H * s, -H * c]; }
    quads.push({ o, u, v, tex: w.tex, lit: lit * (w.side ? .86 : 1) + .22 * flash(t, T.ROOF, .22) + .30 * Math.exp(-(((t - T.TEAM - .05 - (w.side ? .42 + w.b * .13 : (w.b + 1) * .13) - w.f * .05) / .15) ** 2)), r: 7 }); const key = (w.side ? 's' : 'f') + w.f; (full[key] ??= []).push({ o, u, v, lit, done: t > w.at + w.dur && lit > .97 && lit < 1.03, w }); }
  for (const [key, L] of Object.entries(full)) { const need = key[0] === 's' ? 2 : 3, f = +key[1], y = yFloor(f); if (L.length === need && L.every(l => l.done)) lights.push(key[0] === 's' ? { o: [X1, y, -50], u: [0, 0, -(P + W)], v: [0, H, 0], k: .82 } : { o: [-P - W / 2, y, 0], u: [2 * P + W, 0, 0], v: [0, H, 0], k: .95 }); else L.forEach(l => lights.push({ o: l.o, u: l.u, v: l.v, k: l.lit })); }
  const all = smoother((t - 15.9) / 1.7); if (all > 0) lights.push({ o: [-X1, G + PL, Z1], u: [0, 0, -Z1], v: [0, 3 * F, 0], k: .8 * all }, { o: [X1, G + PL, Z1], u: [-2 * X1, 0, 0], v: [0, 3 * F, 0], k: .8 * all });
  // The same app on a phone, by the door.
  { const at = 3.05, on = at - .1, away = 1 - smoother((t - 16.5) / .9); if (t > on && away > .02) { const a = 90 * rad * back((t - at) / .7, .7), h = 212 * away, w = h * 416 / 896, o = [268 - w / 2, G + 3, 150], u = [w, 0, 0], v = [0, h * Math.sin(a), -h * Math.cos(a)], lit = clamp((t - on) / .18); quads.push({ o, u, v, tex: PHONE, lit, r: 64 / 896 * h }); lights.push({ o, u, v, k: lit * .9 }); } }
  return { quads, boxes, lights };
}
// The camera. It holds with a slow drift, and moves between holds without ever stopping: x, y, z of what it looks at, yaw, pitch, distance, and half the height it sees there.
// Where the roof's middle ends up on the screen: 252 pixels from the top, by sliding the lens, so the camera stays right above it.
export const MARKY = 252; const SH = (540 - MARKY) / 540;
const HOLD = [
  [0, 2.02, [-30, G, -770, -33, 45, 2700, 735], [10, G, -650, -18, 38, 2950, 835]],
  [3.12, 4.62, [40, G + 196, 0, -8.5, 4.4, 900, 240], [46, G + 194, 0, -5.5, 4.2, 872, 232]],
  [5.62, 6.98, [16, G + 226, -40, 7, 5.2, 1560, 402], [10, G + 224, -40, 10, 5.2, 1590, 408]],
  [8.02, 9.38, [40, G + 392, -120, 15, 5.6, 2300, 600], [44, G + 392, -120, 18, 5.6, 2350, 610]],
  [10.42, 11.78, [70, G + 560, -200, 23, 6.2, 3150, 826], [76, G + 560, -200, 26, 6.4, 3220, 842]],
  [12.85, 13.92, [64, G + 566, -300, 31, 5.8, 2900, 985], [62, G + 564, -320, 34.5, 6.4, 2910, 988]],
  [14.74, 16.02, [92, G + 490, 132, 41, -4.3, 1735, 642], [108, G + 506, 112, 45, -3.4, 1700, 628]],
  [18.72, 24.0, [0, G + 1056, MID, 0, 90, 7600, 2270, SH], [0, G + 1056, MID, 0, 90, 7400, 2130, SH]]];
const quint = (p0, v0, p1, v1, h, x) => { const x2 = x * x, x3 = x2 * x, x4 = x3 * x, x5 = x4 * x; return p0 * (1 - 10 * x3 + 15 * x4 - 6 * x5) + v0 * h * (x - 6 * x3 + 8 * x4 - 3 * x5) + v1 * h * (-4 * x3 + 7 * x4 - 3 * x5) + p1 * (10 * x3 - 15 * x4 + 6 * x5); };
export function pose(t) { const L = v => [...v.slice(0, 5), Math.log(v[5]), Math.log(v[6]), v[7] ?? 0]; let i = HOLD.findIndex(h => t <= h[1]); if (i < 0) i = HOLD.length - 1; const [a, b, A, B] = HOLD[i], p = L(A), q = L(B), dur = b - a, vel = p.map((v, j) => (q[j] - v) / dur); let r;
  if (t >= a) r = p.map((v, j) => v + vel[j] * (Math.min(t, b + 2) - a)); else { const [a0, b0, A0, B0] = HOLD[i - 1], p0 = L(A0), q0 = L(B0), v0 = p0.map((v, j) => (q0[j] - v) / (b0 - a0)), h = a - b0; r = p.map((v, j) => quint(q0[j], v0[j], v, vel[j], h, (t - b0) / h)); }
  return { x: r[0], y: r[1], z: r[2], yaw: r[3] * rad, pitch: r[4] * rad, D: Math.exp(r[5]), V: Math.exp(r[6]), s: r[7] }; }
export const camera = t => from(pose(t));
export function from(p) { if (Array.isArray(p)) p = { x: p[0], y: p[1], z: p[2], yaw: p[3] * rad, pitch: p[4] * rad, D: p[5], V: p[6], s: p[7] ?? 0 }; const cp = Math.cos(p.pitch), sp = Math.sin(p.pitch), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw), Fw = [-cp * sy, -sp, -cp * cy], R = [cy, 0, -sy], U = [R[1] * Fw[2] - R[2] * Fw[1], R[2] * Fw[0] - R[0] * Fw[2], R[0] * Fw[1] - R[1] * Fw[0]]; return { F: Fw, R, U, pos: [p.x, p.y, p.z].map((v, i) => v - Fw[i] * p.D), tan: p.V / p.D, shift: p.s, p }; }
export const project = (c, q) => { const d = q.map((v, i) => v - c.pos[i]), dot = a => a[0] * d[0] + a[1] * d[1] + a[2] * d[2], z = dot(c.F); return { x: 960 + dot(c.R) / (z * c.tan) * 540, y: 540 - (dot(c.U) / (z * c.tan) + c.shift) * 540, z }; };
const lerp = (t, pts) => { if (t <= pts[0][0]) return pts[0][1]; for (let i = 1; i < pts.length; i++) if (t < pts[i][0]) return mix(pts[i - 1][1], pts[i][1], smoother((t - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]))); return pts[pts.length - 1][1]; };
export function state(t) { t = Math.max(0, t); const o = objects(t); let ring = [0, 1, 0]; for (const [at, amp, far] of [[T.HOME, .5, 2600], [T.FIND, .35, 2600], [T.WIN, .35, 2800], [T.RUN, .4, 3000], [T.ROOF, 2.6, 8200], [T.TEAM, 1.5, 8200]]) { const a = t - at, big = far > 5000; if (a > 0 && a < 3.4) ring = [900 + (far - 900) * out(a / (big ? 3.4 : 2.8), 2), 70 + a * (big ? 260 : 160), amp * Math.exp(-a * (big ? .85 : 1.25)) * clamp(a * 9)]; }
  const wake = t < T.ROOF ? 0 : 700 + 9000 * out((t - T.ROOF) / 3.4, 2);
  const k = Math.round(t * 60), hero = k >= 246 ? 'tex/home.png' : `tex/home/${String(Math.max(138, k)).padStart(5, '0')}.png`;
  return { t, ...o, cam: camera(t), ring, wake, hero, line: lerp(t, [[0, .30], [2.4, .26], [11.9, .30], [12.4, .95], [16.2, .95], [18.8, .5], [20.4, .30]]), dusk: lerp(t, [[0, .04], [2.3, .10], [4.6, .42], [7.2, .62], [11.8, .95], [12.6, 1], [16.4, 1], [18.6, .2]]), fog: lerp(t, [[16.4, 7600], [18.4, 30000]]), pool: 2.6, sharp: t < 4.9 ? .54 : .68, plan: clamp(t / 2.25), planK: t < T.HOME ? 1 : mix(1, .34, smoother((t - T.HOME) / .6)), mark: clamp((t - 17.4) / 1.75) }; }
// How far, in pixels of 1920, the fastest visible point moves while the shutter is open.
export function move(t, shutter = .55, fps = 60) { const a = state(t - shutter / fps / 2), b = state(t + shutter / fps / 2); let m = 0; const pt = (s, q) => project(s.cam, q), add = (p, q) => { const u = pt(a, p), v = pt(b, q); if (u.z < 40 || v.z < 40) return; const inn = c => c.x > -250 && c.x < 2170 && c.y > -200 && c.y < 1280; if (inn(u) || inn(v)) m = Math.max(m, Math.hypot(u.x - v.x, u.y - v.y)); };
  a.quads.forEach((q, i) => { const r = b.quads[i]; if (!r || r.tex !== q.tex) return; for (const x of [0, .5, 1]) for (const y of [0, .5, 1]) add(q.o.map((v, j) => v + x * q.u[j] + y * q.v[j]), r.o.map((v, j) => v + x * r.u[j] + y * r.v[j])); }); if (a.boxes.length === b.boxes.length) a.boxes.forEach((q, i) => { const r = b.boxes[i]; if (r.m !== q.m || r.b[0] - r.a[0] > 40 && q.b[0] - q.a[0] < 700) return; for (const x of [0, 1]) for (const y of [0, 1]) for (const z of [0, 1]) add([x ? q.b[0] : q.a[0], y ? q.b[1] : q.a[1], z ? q.b[2] : q.a[2]], [x ? r.b[0] : r.a[0], y ? r.b[1] : r.a[1], z ? r.b[2] : r.a[2]]); }); for (const x of [-1100, 0, 1100]) for (const z of [-1400, -540, 300]) add([x, G, z], [x, G, z]); return m; }
export const frame = (t, n = 4, fps = 60, shutter = .55) => Array.from({ length: n }, (_, i) => state(t + ((i + .5) / n - .5) * shutter / fps));
