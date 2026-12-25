// What the app's windows cover: the landscape is not drawn there (it can't be seen), which makes drawing it much quicker.
import { STOPS, RISE, FLAT, low, world } from './route.js'; import { BODY } from './cam.js';
const REST = { home: 5.85, lead: 6.35 }, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function hide(c, W, H, inset = 40) { const t = c.t, out = []; if (t > RISE - .25) return out; const f = H / 2 / Math.tan(c.fov * Math.PI / 360);
  for (const s of STOPS) { const prev = STOPS[s.i - 1]?.at ?? 0, next = STOPS[s.i + 1]?.at ?? 99; if (t < Math.max(prev, REST[s.id] ?? 0) || t > next + .5) continue; const [x, z] = world(low(s.u), FLAT), P = [x, BODY, z], ax = [Math.cos(s.yaw), 0, -Math.sin(s.yaw)], near = dot(P.map((v, i) => v - c.pos[i]), c.F); if (near < 1000) continue; const q = [];
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { const u = i * (720 - inset) * .70, v = j * (450 - inset) * .70, d = [P[0] + ax[0] * u - c.pos[0], P[1] + v - c.pos[1], P[2] + ax[2] * u - c.pos[2]], k = dot(d, c.F); if (k < 60) break; q.push([W / 2 + dot(d, c.R) * f / k, H / 2 + dot(d, c.U) * f / k]); }
    if (q.length === 4) out.push(q.map((a, i) => { const b = q[(i + 1) % 4]; const e = [-(b[1] - a[1]), b[0] - a[0]]; return [...e, -(e[0] * a[0] + e[1] * a[1])]; })); }
  return out.slice(0, 3); }
