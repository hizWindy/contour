/**
 * A message (a toast) is never outside an open box (PLAN-V41 T1-6). A dialog, a sheet and the
 * Assistant's card each close at a press beside them, and every message is drawn beside them. But a
 * press on one is for the message: its Undo, or its words. So the box stays open, with what was
 * typed in it.
 *
 * The shared parts have this by themselves: `components/ui/dialog.tsx`, `components/ui/sheet.tsx`
 * (so the sheet from the bottom too) and `components/motion/mic-sheet.tsx`. An alert dialog closes
 * only by its own buttons. That the message can be pressed at all is `components/ui/sonner.tsx`'s.
 */

/** Whether a press, or the focus, landed on a message (Sonner's own mark). */
export function onToast(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest('[data-sonner-toaster]') !== null
}

/** For a box's `onInteractOutside`: a press on a message leaves it open. */
export function keepOpenOnToast(event: Event): void {
  // Radix sends its own event from what was pressed.
  if (onToast(event.target)) event.preventDefault()
}
