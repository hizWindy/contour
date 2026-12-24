// The rectangle that shrinks from the whole picture to the phone's screen.
import { mix, clamp } from './cam.js'; export const FOLD = [47.46, 48.02], SCREEN = { x: 746, y: 236, w: 428, h: 926, r: 58 };
export const fold = t => { let u = clamp((t - FOLD[0]) / (FOLD[1] - .1 - FOLD[0])); const e = u < .5 ? 8 * u ** 4 : 1 - (-2 * u + 2) ** 4 / 2; return { e, x: mix(-3, SCREEN.x, e), y: mix(-3, SCREEN.y, e), w: mix(1926, SCREEN.w, e), h: mix(1086, SCREEN.h, e), r: mix(0, SCREEN.r, Math.min(1, e * 2.5)) }; };
