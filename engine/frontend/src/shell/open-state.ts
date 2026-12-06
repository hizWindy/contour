/**
 * Whether the top bar's command menu (Ctrl+K) and its account menu are open (PLAN-V33 T5-2): a
 * small store each, like the voice bar's (`apps/assistant/voice/store.ts`). On a phone, Home's top
 * row holds the same two menus, moved, not copies, so its buttons open the same ones, and a menu
 * that is open stays open while the bar changes rows (turning the phone, or leaving Home).
 *
 * When no menu is drawn any more (signing out), the store forgets it was open, right after, so a
 * menu drawn again in the same go (the bar changing rows) keeps its state.
 */
import { useEffect, useSyncExternalStore } from 'react'

export interface OpenState {
  isOpen: () => boolean
  setOpen: (open: boolean) => void
  toggle: () => void
  subscribe: (listener: () => void) => () => void
  /** One menu drawn, while it is: the returned function says it is gone. */
  hold: () => () => void
}

export function openState(): OpenState {
  let open = false
  let drawn = 0
  const listeners = new Set<() => void>()
  const setOpen = (next: boolean): void => {
    if (open === next) return
    open = next
    for (const listener of listeners) listener()
  }
  return {
    isOpen: () => open,
    setOpen,
    toggle: () => {
      setOpen(!open)
    },
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    hold: () => {
      drawn += 1
      return () => {
        drawn -= 1
        // React takes the old menu away and draws the new one in the same go: check after it.
        queueMicrotask(() => {
          if (drawn === 0) setOpen(false)
        })
      }
    },
  }
}

/** The top bar's command menu: Ctrl+K, "Go to a page". */
export const COMMAND_MENU = openState()

/** The top bar's account menu, on a phone (the side menu's own has its own state). */
export const ACCOUNT_MENU = openState()

/** Whether the menu is open, and how to open or close it, for the menu drawn here. */
export function useOpenState(state: OpenState): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(state.subscribe, state.isOpen, () => false)
  useEffect(() => state.hold(), [state])
  return [open, state.setOpen]
}
