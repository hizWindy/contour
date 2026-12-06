/**
 * A project's status line (`AppModule.summary`, PLAN-V33 T5-1), loaded late from a file of its
 * own: it downloads only when it is drawn, after Home shows, with the reads it brings, so the first
 * visit stays as it was. Whoever draws it needs no `Suspense`: while its file comes, it keeps the
 * line's height, empty (the file is small; the grey room is the line's own, while its reads come).
 * If its file can't be downloaded (an old file gone after a deploy), there is no line, as when its
 * read fails.
 *
 * It imports nothing but React, on purpose: it is in the first visit, and a first-visit file that
 * the late lines share (like `use-after.ts`) makes the build split the first visit into more files
 * (measured 5 Dec 2026, like `needs-you-shape.ts`).
 */
import { createElement, lazy, Suspense, type ComponentType } from 'react'

/** The line's height while its file comes: one line of `text-ui`. */
const ROOM = createElement('span', {
  'aria-hidden': true,
  'data-slot': 'status-room',
  className: 'block h-5',
})

function NoLine(): null {
  return null
}

export function lateSummary(load: () => Promise<{ default: ComponentType }>): ComponentType {
  const Line = lazy(async (): Promise<{ default: ComponentType }> => {
    try {
      return await load()
    } catch {
      return { default: NoLine }
    }
  })
  return function LateSummary() {
    return createElement(Suspense, { fallback: ROOM }, createElement(Line))
  }
}
