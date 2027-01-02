// @vitest-environment node
/**
 * Where Today's tiles sit (PLAN-V41 T1-4, choice 8): the shape of the day by its meetings, and each
 * tile's column by that shape, read from the classes that decide it. What a browser makes of them
 * (each tile's height, and no blank space over 80px) is `scripts/today-page.js`'s to check.
 */
import { describe, expect, it } from 'vitest'
import { DAY_SHAPES, dayShapeOf, placesOf, type DayShape } from './layout'

/** Where a tile sits, from 576px of room (`@xl`) or from 896px (`@4xl`). */
function column(place: string, from: '@xl' | '@4xl'): string {
  const classes = place.split(' ').filter((one) => one.startsWith(`${from}/today:`))
  const has = (part: string) => classes.some((one) => one.includes(part))
  if (classes.length === 0) return 'whole'
  const side = has('float-right') ? 'right' : 'left'
  const width = has('200%/3') ? 'two thirds' : has('100%/3') ? 'a third' : 'half'
  return `${side}, ${width}${has('clear-none') ? ', beside' : ''}`
}

describe('the shape of the day', () => {
  it.each<[string, { today: number; tomorrow: number } | null, DayShape]>([
    ['no Your day at all', null, 'none'],
    ['no meetings', { today: 0, tomorrow: 0 }, 'line'],
    ['none today, three tomorrow (folded)', { today: 0, tomorrow: 3 }, 'line'],
    ['one today', { today: 1, tomorrow: 0 }, 'short'],
    ['one today, one tomorrow (shown)', { today: 1, tomorrow: 1 }, 'medium'],
    ['one today, two tomorrow', { today: 1, tomorrow: 2 }, 'medium'],
    ['one today, three tomorrow', { today: 1, tomorrow: 3 }, 'tall'],
    ['two today', { today: 2, tomorrow: 0 }, 'medium'],
    ['two today, two tomorrow', { today: 2, tomorrow: 2 }, 'tall'],
    ['three today, five tomorrow (folded)', { today: 3, tomorrow: 5 }, 'medium'],
    ['four today', { today: 4, tomorrow: 0 }, 'tall'],
    ['nine today', { today: 9, tomorrow: 9 }, 'tall'],
  ])('%s', (_name, meetings, shape) => {
    expect(dayShapeOf(meetings)).toBe(shape)
  })
})

describe('each tile’s column, on a laptop', () => {
  it.each<[DayShape, string, string, string, string]>([
    // Next up, Your day, Tasks, Waiting on you.
    ['none', 'whole', 'whole', 'left, half', 'right, half'],
    ['line', 'whole', 'whole', 'left, half', 'right, half'],
    ['short', 'left, two thirds', 'right, a third', 'right, a third', 'left, two thirds'],
    ['medium', 'left, two thirds', 'right, a third', 'left, two thirds', 'right, a third'],
    ['tall', 'left, two thirds', 'right, a third', 'left, a third', 'left, a third, beside'],
  ])('a %s day', (shape, next, day, tasks, waiting) => {
    const places = placesOf(shape)
    // A tile with no class from 896px keeps its place from 576px: the two halves, or the whole.
    const at = (place: string) =>
      column(place, '@4xl') === 'whole' ? column(place, '@xl') : column(place, '@4xl')
    expect([at(places.next), at(places.day), at(places.tasks), at(places.waiting)]).toEqual([
      next,
      day,
      tasks,
      waiting,
    ])
  })
})

describe('each tile’s column, on a tablet', () => {
  it.each<[DayShape, string, string, string]>([
    // Your day, Tasks, Waiting on you. Next up is always the whole width there.
    ['none', 'whole', 'left, half', 'right, half'],
    ['line', 'whole', 'left, half', 'right, half'],
    ['short', 'left, half', 'right, half', 'left, half'],
    ['medium', 'left, half', 'right, half', 'right, half'],
    ['tall', 'left, half', 'right, half', 'right, half'],
  ])('a %s day', (shape, day, tasks, waiting) => {
    const places = placesOf(shape)
    expect(column(places.next, '@xl')).toBe('whole')
    expect([places.day, places.tasks, places.waiting].map((place) => column(place, '@xl'))).toEqual(
      [day, tasks, waiting],
    )
  })
})

describe('one small tile', () => {
  it('takes its row whole under a whole Next up, and keeps its column beside Your day', () => {
    for (const shape of DAY_SHAPES) {
      const one = placesOf(shape, 1)
      const alone = shape === 'none' || shape === 'line'
      expect([one.tasks, one.waiting]).toEqual(
        alone ? ['', ''] : [placesOf(shape).tasks, placesOf(shape).waiting],
      )
    }
  })
})
