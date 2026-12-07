/**
 * Calendar's parts around the app load late, in files of their own (PLAN-V35 T6-2 and T6-9): the
 * profile menu's rows (`account-items.tsx`) and the part the frame draws for them (`frame.tsx`),
 * with the hooks and the dialog they bring. The menu and the frame are in the first visit; these
 * are not (the same pattern as the Assistant's `parts.ts`).
 *
 * A part is downloaded only when it is drawn, so never for a person who doesn't see Calendar. If
 * its file can't be downloaded (an old file gone after a deploy), it shows nothing.
 */
import { lazy, type ComponentType } from 'react'

/** What a part shows when its file can't be downloaded. */
function Nothing(): null {
  return null
}

function late(load: () => Promise<ComponentType>) {
  return lazy(async (): Promise<{ default: ComponentType }> => {
    try {
      return { default: await load() }
    } catch {
      return { default: Nothing }
    }
  })
}

/** The profile menu's rows: "Connect Outlook calendar", or who is connected and Disconnect. */
export const CalendarAccountItems = late(
  async () => (await import('./account-items')).CalendarAccountItems,
)
/** Drawn once in the frame: it reads whether Outlook is connected, and holds Disconnect's card. */
export const CalendarFrame = late(async () => (await import('./frame')).CalendarFrame)
