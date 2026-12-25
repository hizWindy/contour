// One camera for the whole film: a low glide at night, eleven stops along the route, then straight up until the route is the mark.
import { mix, clamp, smoother, STOPS, K, RISE, HIT, FLAT } from './route.js';
export const BODY = 700, FRAME = { D: 1500, V: 392, pitch: .115, up: 62 };   // a screen's height above the ground, and how the camera frames it
const io = (x, p = 3) => { x = clamp(x); return x < .5 ? .5 * (2 * x) ** p : 1 - .5 * (2 - 2 * x) ** p; }, out = (x, p = 3) => 1 - (1 - clamp(x)) ** p;
export const LIGHTS = [[-165, 1165, -3], [-590, 300, -.6], [640, 60, .6], [0, 0, 1.8], [-1180, -820, 1.2], [1240, -900, 2.4]];
// Where the camera is between two moments: a hold drifts a little; a move is quick in the middle and soft at its ends.
const half = i => i === 0 ? .52 : i > 7 ? .29 : i === 7 ? .36 : .45;
export function pose(t) {
  const st = (s, k) => ({ x: s.x, y: BODY + FRAME.up, z: s.z, yaw: s.yaw + mix(-.075, .06, k), pitch: FRAME.pitch - .02 * k, D: FRAME.D * mix(1.0, .965, k), V: FRAME.V * mix(1.0, .965, k) });
  const stay = i => { const a = STOPS[i].at, b = STOPS[i + 1]?.at ?? RISE; return st(STOPS[i], clamp((t - a) / (b - a))); };
  const title = { x: mix(-170, 0, clamp(t / 4.8)), y: 196 + 4 * t, z: 1250 - 170 * t, yaw: -.42 + .052 * t, pitch: .118 + .008 * t, D: 1900 - 30 * t, V: 640 - 14 * t };
  const blend = (a, b, e, k = 0) => ({ x: mix(a.x, b.x, e), y: mix(a.y, b.y, e) + 90 * k, z: mix(a.z, b.z, e), yaw: mix(a.yaw, b.yaw, e), pitch: mix(a.pitch, b.pitch, e) + .05 * k, D: Math.exp(mix(Math.log(a.D), Math.log(b.D), e)) * (1 + .10 * k), V: Math.exp(mix(Math.log(a.V), Math.log(b.V), e)) * (1 + .16 * k) });
  let p; const i = STOPS.findIndex((s, j) => t < (STOPS[j + 1]?.at ?? 1e9) - half(j + 1) && t >= 0) ; const n = i < 0 ? STOPS.length - 1 : i, s = STOPS[n], h = half(n);
  if (t < s.at + h) { const e = io((t - s.at + h) / (2 * h), n ? 2.7 : 3), k = Math.sin(Math.PI * clamp((t - s.at + h) / (2 * h))) ** 2; p = blend(n ? stay(n - 1) : title, stay(n), e, n ? k : 0); } else p = stay(n);
  // Up: the camera leans over until it looks straight down on the whole route.
  const r = io((t - RISE + .12) / 1.9, 2.3), wide = io((t - RISE + .12) / 1.62, 1.9); if (r > 0) { const lean = io((t - RISE + .12) / 1.7, 2.2), top = { x: 10 * K, y: 0, z: -3.75 * K, yaw: 0, pitch: Math.PI / 2, D: 13000, V: 3900 }; p = { x: mix(p.x, top.x, r), y: mix(p.y, 0, r), z: mix(p.z, top.z, r), yaw: mix(p.yaw, 0, lean), pitch: mix(p.pitch, top.pitch, lean), D: Math.exp(mix(Math.log(p.D), Math.log(top.D), wide)), V: Math.exp(mix(Math.log(p.V), Math.log(top.V), wide)) }; p.V *= 1 - .035 * smoother((t - 35) / 3.4); }
  // The hit: out again, until the route is the mark over the name.
  const f = out((t - HIT) / 1.15, 3.4); if (f > 0) { p.V = Math.exp(mix(Math.log(p.V), Math.log(540 * K / MARKPX), f)); p.z = mix(p.z, (8 + (540 - MARKY) / MARKPX - 21) * K, f); p.D = mix(p.D, 60000, f); }
  return p;
}
export const MARKPX = 15.625, MARKY = 192;                                   // the finished mark: pixels per unit, and where its box starts
const bump = (t, a, b, c, d) => smoother((t - a) / (b - a)) * (1 - smoother((t - c) / (d - c)));
export const light = t => { const day = bump(t, 4.62, 5.7, 16.25, 17.25) + bump(t, 21.25, 22.3, 33.35, 34.7); return { day, mood: mix(.0, .25, smoother((t - 5) / 2)) + .55 * smoother((t - 33.6) / 1.2) }; };
export function camera(t) {
  const p = pose(t), cp = Math.cos(p.pitch), sp = Math.sin(p.pitch), sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
  const F = [-cp * sy, -sp, -cp * cy], R = [cy, 0, -sy], U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]], c = [p.x, p.y, p.z], pos = c.map((v, i) => v - F[i] * p.D);
  const L = light(t), rise = smoother((t - RISE) / 1.6);
  const signals = LIGHTS.map(([x, z, at], i) => { const a = t - at; if (a < 0) return [0, 0, 0, 0]; const go = 1 - smoother((t - 4.5) / .7); return [x, z, a, clamp(a * 6) * (i === 3 ? 1.05 : .9) * Math.max(go, 0)]; });
  { const n = STOPS.findLast(s => t >= s.at - .1); if (n && t < RISE + .5) signals[6] = [n.x, n.z + 40, t - n.at + .1, .55 * (1 - .6 * L.day) * clamp((t - n.at + .1) * 5) * (1 - rise)]; if (t > 4.78 && t < 7) signals[7] = [0, 0, t - 4.78, 1.1 * Math.exp(-(t - 4.78) * 1.1)]; }
  return { F, R, U, pos, c, fov: 2 * Math.atan(p.V / p.D) * 180 / Math.PI, fog: mix(mix(3300, 4200, smoother((t - 4.6) / 1)), 90000, smoother((t - RISE - .1) / 1.2)), mood: L.mood, t, signals, glow: 1, lines: 1, day: L.day, pose: p };
}
export const frame = (t, n = 4, fps = 60, shutter = .55) => Array.from({ length: n }, (_, i) => camera(Math.max(0, t + ((i + .5) / n - .5) * shutter / fps)));
