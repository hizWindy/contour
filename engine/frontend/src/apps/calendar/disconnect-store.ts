/**
 * Whether "Disconnect your Outlook calendar?" is open (PLAN-V35 T6-2). The profile menu's row asks
 * for it, and the part the frame draws shows it (`frame.tsx`): a card can't live inside a menu
 * that closes as its row is pressed. One small store, like the mic check's.
 */
import { useSyncExternalStore } from 'react'

let open = false
const listeners = new Set<() => void>()

function set(next: boolean): void {
  if (open === next) return
  open = next
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function openDisconnect(): void {
  set(true)
}

export function closeDisconnect(): void {
  set(false)
}

export function useDisconnectOpen(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => open,
    () => false,
  )
}
