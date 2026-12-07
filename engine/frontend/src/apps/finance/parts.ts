/**
 * Finance's parts around the app load late, in files of their own (PLAN-V35 T2-4): the lines of
 * its Home card (`home-lines.tsx`) and its Ctrl+K entry (`links.tsx`), with the hooks they bring.
 * The menu, Home and Ctrl+K are in the first visit, so only the card's frame and the words are
 * there (the same pattern as the Assistant's `parts.ts`).
 *
 * A part is downloaded only when it is drawn. If its file can't be downloaded (an old file gone
 * after a deploy), it shows nothing.
 */
import { lazy, type ComponentType } from 'react'
import type { CommandsProps } from '@/shell/nav'

export const loadFinanceLinks = () => import('./links')
export const loadHomeLines = () => import('./home-lines')

type Links = Awaited<ReturnType<typeof loadFinanceLinks>>

/** What a part shows when its file can't be downloaded. */
function Nothing(): null {
  return null
}

function late<Parts, P extends object>(
  load: () => Promise<Parts>,
  pick: (parts: Parts) => ComponentType<P>,
) {
  return lazy(async (): Promise<{ default: ComponentType<P> }> => {
    try {
      return { default: pick(await load()) }
    } catch {
      return { default: Nothing }
    }
  })
}

export const FinanceCommands = late<Links, CommandsProps>(
  loadFinanceLinks,
  (links) => links.FinanceCommands,
)
export const FinanceHomeLines = late(loadHomeLines, (lines) => lines.FinanceHomeLines)
