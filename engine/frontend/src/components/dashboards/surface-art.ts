/**
 * The shapes behind a dashboard (PLAN-V30 T3-3, Decided in chat 6): three soft colour fields, each a
 * family of contour rings like a map's hill. Every ring is filled with its field's tint at
 * `RING_OPACITY`, so the tint builds up towards the middle in flat steps (never a blend), and every
 * ring is drawn as a 1px contour line. The rings are smooth closed curves, worked out once when the
 * file loads, always the same.
 */

/** Each ring's fill: the field's tint at this opacity. */
export const RING_OPACITY = 0.18
/** Rings in a field. */
export const RINGS = 7
/** The opacity of a field's tint at its middle, where every ring overlaps. */
export const FIELD_OPACITY_MAX = 1 - (1 - RING_OPACITY) ** RINGS

/** The drawing's size: every ring stays inside it, so no ring is cut at the edge of its picture. */
export const VIEW_WIDTH = 1000
export const VIEW_HEIGHT = 800

export interface Field {
  key: string
  /** Which of `--dash-field-1` to `--dash-field-3`. */
  tone: 1 | 2 | 3
  /** The rings' paths, the outermost first, so each inner ring is drawn over the one around it. */
  rings: string[]
}

interface Shape {
  /** Waves around the ring: [how many, how big, where it starts]. */
  waves: ReadonlyArray<readonly [number, number, number]>
  /** How far the middle of the inner rings sits from the outer ring's, in drawing units. */
  drift: readonly [number, number]
}

const POINTS = 20
const CENTRE_X = VIEW_WIDTH / 2
const CENTRE_Y = VIEW_HEIGHT / 2
/** The outermost ring's radius, and how much wider than tall the rings are. */
const OUTER = 330
const INNER = 70
const WIDE = 1.3

function round(value: number): string {
  return (Math.round(value * 10) / 10).toString()
}

/** A smooth closed curve through the points (Catmull-Rom, written as cubic Béziers). */
function closedCurve(points: ReadonlyArray<readonly [number, number]>): string {
  const count = points.length
  const at = (index: number) => points[(index + count) % count] ?? [0, 0]
  let path = `M${round(at(0)[0])} ${round(at(0)[1])}`
  for (let index = 0; index < count; index += 1) {
    const [x0, y0] = at(index - 1)
    const [x1, y1] = at(index)
    const [x2, y2] = at(index + 1)
    const [x3, y3] = at(index + 2)
    path +=
      `C${round(x1 + (x2 - x0) / 6)} ${round(y1 + (y2 - y0) / 6)} ` +
      `${round(x2 - (x3 - x1) / 6)} ${round(y2 - (y3 - y1) / 6)} ${round(x2)} ${round(y2)}`
  }
  return `${path}Z`
}

/** One ring: a wavy ellipse. Outer rings wave a little more, as a map's lines do. */
function ring(shape: Shape, step: number): string {
  const share = step / (RINGS - 1)
  const radius = INNER + (OUTER - INNER) * share
  const middleX = CENTRE_X + shape.drift[0] * (1 - share)
  const middleY = CENTRE_Y + shape.drift[1] * (1 - share)
  const points: Array<readonly [number, number]> = []
  for (let index = 0; index < POINTS; index += 1) {
    const angle = (index / POINTS) * Math.PI * 2
    const wave = shape.waves.reduce(
      (sum, [count, size, start]) =>
        sum + size * (0.6 + 0.4 * share) * Math.sin(count * angle + start),
      0,
    )
    const reach = radius * (1 + wave)
    points.push([middleX + Math.cos(angle) * reach * WIDE, middleY + Math.sin(angle) * reach])
  }
  return closedCurve(points)
}

function field(key: string, tone: Field['tone'], shape: Shape): Field {
  const rings = Array.from({ length: RINGS }, (_, index) => ring(shape, RINGS - 1 - index))
  return { key, tone, rings }
}

/** Mist at the top right, Eucalyptus on the left, Sand at the bottom right. */
export const FIELDS: readonly Field[] = [
  field('mist', 1, {
    waves: [
      [2, 0.07, 0.4],
      [3, 0.045, 1.9],
      [5, 0.02, 0.7],
    ],
    drift: [-40, 30],
  }),
  field('eucalyptus', 2, {
    waves: [
      [2, 0.06, 2.2],
      [3, 0.05, 0.3],
      [4, 0.02, 1.4],
    ],
    drift: [45, -20],
  }),
  field('sand', 3, {
    waves: [
      [2, 0.065, 1.1],
      [3, 0.04, 2.8],
      [5, 0.025, 0.2],
    ],
    drift: [-30, -35],
  }),
]
