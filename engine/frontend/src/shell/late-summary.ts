/**
 * A project's status line (`AppModule.summary`, PLAN-V33 T5-1), loaded late from a file of its
 * own: it downloads only when it is drawn, after Home shows, with the reads it brings, so the first
 * visit stays as it was. Whoever draws it gives it a `Suspense` that keeps its room
 * (`StatusRoom`). If its file can't be downloaded (an old file gone after a deploy), there is no
 * line, as when its read fails.
 */
import { lazy, type ComponentType } from 'react'

function NoLine(): null {
  return null
}

export function lateSummary(load: () => Promise<{ default: ComponentType }>): ComponentType {
  return lazy(async (): Promise<{ default: ComponentType }> => {
    try {
      return await load()
    } catch {
      return { default: NoLine }
    }
  })
}
