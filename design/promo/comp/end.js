// The last 7.2 seconds: the camera bursts up off the hilltop to the app's own opening view, and a ring of offices lights up around it.
import { mix, clamp, smoother } from './cam.js'; export const LAND = 34;
export const SIGNALS = [{ at: 50.55, x: -560, z: -196 }, { at: 50.85, x: 552, z: -222 }, { at: 51.15, x: 606, z: 92 }, { at: 51.45, x: 425, z: 292 }, { at: 51.75, x: -404, z: 288 }, { at: 52.05, x: -604, z: 120 }];
const expo = x => x <= 0 ? 0 : x >= 1 ? 1 : 1 - Math.pow(2, -10 * x);
export function camera(t) {
  const u = t - 50.4, burst = expo(u / 1.5), drift = clamp(u / 7.2); const V = Math.exp(mix(Math.log(96), Math.log(352), burst)) * mix(1, 1.11, drift), yaw = mix(.42, .115, burst) * 1 - .115 * drift, D = 1500, pitch = Math.PI / 2 - .0;
  const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw); const F = [-cp * sy, -sp, -cp * cy], R = [cy, 0, -sy], U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]]; const c = [0, 330, 0], pos = c.map((v, i) => v - F[i] * D);
  const signals = SIGNALS.map(({ at, x, z }) => { const a = t - at; return a < 0 ? [0, 0, 0, 0] : [x, z, a, clamp(a * 7) * (.6 + .38 * Math.exp(-a * 1.7) + .05 * Math.sin(a * 2.1 + x))]; });
  for (const at of [50.4, 51.0]) { const a = t - at; signals.push(a >= 0 && a < 4 ? [0, 0, a * .82, clamp(a * 12) * (at === 50.4 ? 1.15 : .5) * (1 - .92 * smoother(a / .55))] : [0, 0, 0, 0]); }
  return { F, R, U, pos, c, fov: 2 * Math.atan(V / D) * 180 / Math.PI, fog: 60000, mood: .14, t, signals, glow: 1, lines: 1, day: 0 };
}
export const frame = (t, n = 4, fps = 60, shutter = .55) => Array.from({ length: n }, (_, i) => camera(t + ((i + .5) / n - .5) * shutter / fps));
