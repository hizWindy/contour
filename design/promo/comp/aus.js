// Scene 4's camera, by the film's own seconds. It starts straight above the middle, where the menu's target icon was, then leans back.
import { mix, clamp, smoother } from './cam.js';
export const LAND = 34, START = 14.4;
export const CITIES = [
  { name: 'Sydney', at: 15.0, x: 619.9, z: 320.2 }, { name: 'Melbourne', at: 15.3, x: 392.2, z: 452 }, { name: 'Adelaide', at: 15.45, x: 186.3, z: 318 }, { name: 'Brisbane', at: 15.6, x: 712, z: 62.7 },
  { name: 'Canberra', at: 15.75, x: 542, z: 360 }, { name: 'Perth', at: 16.05, x: -590, z: 240 }, { name: 'Darwin', at: 16.2, x: -101.2, z: -600 }, { name: 'Hobart', at: 16.35, x: 445, z: 660 },
];
export const SIGNALS = CITIES;
export function camera(t) {
  const a = t - START, lean = smoother((a + .1) / 2.3), into = Math.exp(-Math.max(0, a + .45) * 4.2), drift = Math.max(0, a - 1);
  const c = [mix(0, -330, lean) + drift * 9, 60, mix(0, 78, lean)], yaw = mix(-.10, .26, lean) + drift * .012, pitch = mix(Math.PI / 2, .84, lean), D = 5200, V = mix(860, 700, lean) * (1 + 3.2 * into) - drift * 7;
  const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw), F = [-cp * sy, -sp, -cp * cy], R = [cy, 0, -sy], U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
  const pos = c.map((v, i) => v - F[i] * D);
  const signals = CITIES.map(({ at, x, z }) => { const b = t - at; return b < 0 ? [0, 0, 0, 0] : [x, z, b, clamp(b * 8) * .92]; });
  const scans = [0, 1.2, 2.4].map(at => { const b = a - at; return b < 0 || b > 2.6 ? [0, 0, 0, 0] : [60, 40, 1250 * (1 - Math.pow(1 - clamp(b / 2.6), 1.9)), clamp(b * 8) * Math.pow(1 - b / 2.6, 1.1) * .95]; });
  return { F, R, U, pos, c, fov: 2 * Math.atan(V / D) * 180 / Math.PI, fog: 14000, mood: 0, t, signals, scans, glow: .95, lines: 1.15 };
}
export const frame = (t, n = 4, fps = 60, shutter = .55) => Array.from({ length: n }, (_, i) => camera(t + ((i + .5) / n - .5) * shutter / fps));
