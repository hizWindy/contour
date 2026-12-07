/**
 * Where the keyboard's focus goes after an approver's change (PLAN-V35 T2-6). Approve, Mark paid,
 * Send back and Undo approve take their own button away (the claim moved a step), and a dialog
 * can't give the focus back to a button that is gone: the focus would drop to the top of the
 * page, and a keyboard or screen reader user would start again from the menu.
 *
 * `remember` is called as the button is pressed (or its question opens), and `back` once the
 * change is in (or the question closes). The focus then goes to the first of these that is
 * there:
 *
 * 1. the button that was pressed, when it is still there and can be used (Cancel, Esc, a batch
 *    that changed nothing);
 * 2. the open claim's panel, when the change was made from it;
 * 3. the changed claim's row in the list;
 * 4. the row that took its place (the next one, or the last), when the claim left this list;
 * 5. the list itself, when it has no rows left.
 *
 * The list is read again after a change, so a row can leave a moment later. Until the person
 * moves the focus themselves (or `WATCH_MS` passes), the page is watched, and a focus that is
 * lost again is put back the same way.
 */
import { useEffect, useState, type RefObject } from 'react'

/** How long the page is watched for the focus being lost again, after a change. */
const WATCH_MS = 10_000

const ROW = '[data-claim-row]'

interface Held {
  /** What had the focus as the button was pressed. */
  opener: HTMLElement | null
  /** The claims the change is about. */
  ids: readonly string[]
  /** Where the first of them was in the list. */
  index: number
  /** The change is in: the focus is put back, and kept, from now. */
  due: boolean
  /** Where this put the focus last. */
  last: HTMLElement | null
}

export interface FocusBack {
  /** Call as a change starts: keeps what has the focus, and where these claims are in the list. */
  remember: (ids: readonly string[]) => void
  /**
   * Call once the change is in, or its question closed. `now`: put the focus back whatever has
   * it (a dialog that has just closed); else only once it is lost.
   */
  back: (now?: boolean) => void
}

/** Nothing the person can use has the focus. */
function lost(): boolean {
  const active = document.activeElement
  return (
    active === null ||
    active === document.body ||
    !active.isConnected ||
    active.matches(':disabled')
  )
}

function usable(element: HTMLElement | null): element is HTMLElement {
  return (
    element !== null &&
    element.isConnected &&
    !element.matches(':disabled') &&
    element.closest('[inert]') === null
  )
}

/** The open claim's panel: the side panel, or the sheet on a phone. */
function openPanel(): HTMLElement | null {
  const slot = document.querySelector<HTMLElement>('[data-slot="claim-panel"]')
  return slot?.closest<HTMLElement>('[role="dialog"]') ?? null
}

function inList(list: HTMLElement | null, held: Held): HTMLElement | null {
  if (!list?.isConnected) return null
  for (const id of held.ids) {
    const link = list.querySelector<HTMLElement>(`[data-claim-row="${CSS.escape(id)}"] a`)
    if (link) return link
  }
  const rows = list.querySelectorAll<HTMLElement>(`${ROW} a`)
  return rows[Math.min(held.index, rows.length - 1)] ?? list
}

interface Tools extends FocusBack {
  /** The person moved the focus themselves: it is theirs from here. */
  moved: (event: FocusEvent) => void
  stop: () => void
}

/** One set of functions for the page's whole life: its buttons and dialogs keep them. */
function makeTools(list: RefObject<HTMLElement | null>): Tools {
  let held: Held | null = null
  let watch: { page: MutationObserver; timer: ReturnType<typeof setTimeout> } | null = null

  const stop = (): void => {
    if (watch) {
      watch.page.disconnect()
      clearTimeout(watch.timer)
      watch = null
    }
    held = null
  }
  const put = (): void => {
    if (!held) return
    const to = usable(held.opener) ? held.opener : (openPanel() ?? inList(list.current, held))
    if (!to) return
    held.last = to
    to.focus()
  }
  return {
    stop,
    moved: (event) => {
      if (held?.due && event.target !== held.last) stop()
    },
    remember: (ids) => {
      stop()
      const active = document.activeElement
      const rows = [...(list.current?.querySelectorAll(ROW) ?? [])]
      const index = rows.findIndex((row) => ids.includes(row.getAttribute('data-claim-row') ?? ''))
      held = {
        opener: active instanceof HTMLElement && active !== document.body ? active : null,
        ids,
        index: Math.max(index, 0),
        due: false,
        last: null,
      }
    },
    back: (now = false) => {
      if (!held) return
      held.due = true
      if (now || lost()) put()
      if (watch) return
      const page = new MutationObserver(() => {
        if (held && lost()) put()
      })
      page.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['disabled'],
      })
      watch = { page, timer: setTimeout(stop, WATCH_MS) }
    },
  }
}

/** `list`: the part of the page that holds the rows. It takes the focus when no row is left. */
export function useFocusBack(list: RefObject<HTMLElement | null>): FocusBack {
  const [tools] = useState(() => makeTools(list))
  useEffect(() => {
    document.addEventListener('focusin', tools.moved)
    return () => {
      document.removeEventListener('focusin', tools.moved)
      tools.stop()
    }
  }, [tools])
  return tools
}
