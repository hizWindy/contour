// The landscape's camera for the first 14.4 seconds. One path: a low glide over the night hills, up to look straight down
// (there it equals the app's own opening screen), then the sun comes up and the camera tips back to the horizon.
export const BEAT = 0.6, BAR = 2.4;
export const mix = (a, b, k) => a + (b - a) * k, clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const smoother = x => { x = clamp(x); return x * x * x * (x * (6 * x - 15) + 10); };
export const LAND = 34;                                   // a layer's thickness
// Each signal: when it lights, where it is.
export const SIGNALS = [
  { at: 1.2, x: -165, z: 1165 }, { at: 2.4, x: -590, z: 300 }, { at: 3.0, x: 640, z: 60 }, { at: 3.6, x: 0, z: 0 },
];
const bump = (t, a, b, c, d) => smoother((t - a) / (b - a)) * (1 - smoother((t - c) / (d - c)));
export function camera(t) {
  const s = smoother((t - 4.45) / 2.65), sD = smoother((t - 4.6) / 2.6), back = smoother((t - 9.75) / 2.1), push = clamp((t - 7) / 3.2);
  const c = [mix(-150 + 26 * t, 0, s), mix(70 + 4 * t, 330, s), mix(1330 - 205 * t, 0, s)];
  let yaw = mix(-.40 + .052 * t, 0, s), pitch = mix(.235 + .016 * t, Math.PI / 2, s);
  let D = Math.exp(mix(Math.log(1780 - 30 * t), Math.log(9000), sD)), V = mix(600 - 14 * t, 405, s) * mix(1, .955, push);
  if (back > 0) { yaw = mix(0, .34 - .02 * (t - 12), back); pitch = mix(Math.PI / 2, .215, back); D = Math.exp(mix(Math.log(9000), Math.log(2100), back)); V *= mix(1, 1.75, back); c[1] = mix(330, 60, back); c[2] = mix(0, 120 - 26 * (t - 12), back); }
  const cp = Math.cos(pitch), sp = Math.sin(pitch), sy = Math.sin(yaw), cy = Math.cos(yaw);
  const F = [-cp * sy, -sp, -cp * cy], R = [cy, 0, -sy], U = [R[1] * F[2] - R[2] * F[1], R[2] * F[0] - R[0] * F[2], R[0] * F[1] - R[1] * F[0]];
  const pos = c.map((v, i) => v - F[i] * D);
  // The lights run to the middle as the camera arrives above. The middle one waits, dimmed, while words sit on it.
  const fade = 1 - smoother((t - 7.25) / 1.05), signals = SIGNALS.map(({ at, x, z }, i) => { const a = t - at; if (a < 0 || fade <= 0) return [0, 0, 0, 0]; const gi = smoother((t - 6.32 - i * .04) / .86);
    const wait = i === 3 ? 1 - .72 * bump(t, 4.9, 5.4, 6.75, 7.12) : 1 - .35 * bump(t, 6.3, 6.6, 6.85, 7.12); return [mix(x, 0, gi), mix(z, 0, gi), a, clamp(a * 6) * wait * mix(1, .62, gi) * fade]; });
  // The music drops at 7.2: rings of light run out over the hill.
  for (const at of [7.2, 7.8]) { const a = t - at; if (a >= 0 && a < 4) signals.push([0, 0, a * .82, clamp(a * 12) * (at === 7.2 ? 1.15 : .55) * (1 - .92 * smoother(a / .55))]); }
  return { F, R, U, pos, c, fov: 2 * Math.atan(V / D) * 180 / Math.PI, fog: mix(mix(3300, 60000, sD), 3500, back), mood: smoother((t - 5.6) / 1.5) * 1, t, signals, glow: 1, lines: 1, day: smoother((t - 9.75) / 1.5) };
}
// The frame at t as a few sub-frames, half a frame apart in all.
export const frame = (t, n = 4, fps = 60, shutter = .55) => Array.from({ length: n }, (_, i) => camera(t + ((i + .5) / n - .5) * shutter / fps));
