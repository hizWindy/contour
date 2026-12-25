// The route: the lower stroke of the Contour mark, laid over the landscape. Eleven stops sit on it, one per screen.
import { mix, clamp, smoother } from '../cam.js'; export { mix, clamp, smoother };
export const K = 560, FLAT = .5, Y0 = 500;                                   // units per mark unit; how flat the route lies during the flight; the line's height
const LOW = [[6, 21], [10, 13], [14, 13], [16, 18], [18, 23], [22, 23], [26, 13]], UP = [[6, 15], [10, 9], [14, 9], [16, 13], [18, 17], [22, 17], [26, 9]];
const bez = (P, u) => { const i = u >= 1 ? 3 : 0, k = clamp(u >= 1 ? u - 1 : u), q = 1 - k, a = q * q * q, b = 3 * q * q * k, c = 3 * q * k * k, d = k * k * k; return [0, 1].map(j => a * P[i][j] + b * P[i + 1][j] + c * P[i + 2][j] + d * P[i + 3][j]); };
export const low = u => bez(LOW, u), upper = u => bez(UP, u);                // u runs from 0 to 2
export const world = ([mx, my], zk = 1) => [(mx - 6) * K, (my - 21) * K * zk]; // to landscape x and z
// Even steps along the route.
const N = 1200, table = k => { const t = [0]; let p = world(low(0), k); for (let i = 1; i <= N; i++) { const q = world(low(i / N * 2), k); t.push(t[i - 1] + Math.hypot(q[0] - p[0], q[1] - p[1])); p = q; } return t; }, near = table(FLAT), full = table(1);
export const uAt = (s, tab = near) => { const d = clamp(s) * tab[N]; let a = 0, b = N; while (b - a > 1) { const m = (a + b) >> 1; tab[m] <= d ? a = m : b = m; } return (a + (d - tab[a]) / (tab[b] - tab[a] || 1)) / N * 2; };
export const STOPS = [['home', 4.8], ['lead', 7.2], ['research', 12.0], ['company', 14.4], ['assistant', 16.8], ['deals', 21.6], ['meeting', 25.2], ['calendar', 28.8], ['finance', 30.0], ['ops', 31.2], ['reporting', 32.4]].map(([id, at], i, a) => { const u = uAt(i / (a.length - 1)), p = world(low(u), FLAT), q = world(low(Math.min(2, u + .01)), FLAT), r = world(low(Math.max(0, u - .01)), FLAT); const slope = Math.atan2(q[1] - r[1], q[0] - r[0]); return { id, at, i, u, v: uAt(i / (a.length - 1), full), x: p[0], z: p[1], yaw: clamp(-slope * .30, -.2, .2) }; });
export const S = Object.fromEntries(STOPS.map(s => [s.id, s])); export const RISE = 33.6, HIT = 38.4, END = 44.4;
