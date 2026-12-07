/**
 * Words typed into a card line's note and not saved yet (PLAN-V35 T3-6). They are kept for this
 * visit, so closing the line's panel (Esc, a click outside, another line) never drops them
 * quietly: the panel opens on them again, with "This note isn't saved yet." and Save and Cancel.
 *
 * - **In this page's memory only:** never in the browser's storage, so a refresh or a closed tab
 *   forgets them (TBC: `engine/DESIGN.md` keeps a call note through a refresh; a card line's note
 *   is one short line, and Finance's words stay off a shared computer this way).
 * - **Each person's own:** kept by the person and the line, and all forgotten at sign-out.
 * - **Gone once saved or cancelled.**
 */
import { onSignOut } from '@/api/hooks/auth'

const drafts = new Map<string, string>()

function keyOf(person: string, line: string): string {
  return `${person}:${line}`
}

/** The words this person typed for this line and didn't save, or null. */
export function noteDraft(person: string, line: string): string | null {
  return drafts.get(keyOf(person, line)) ?? null
}

/** Keeps the typed words. `null` forgets them: they were saved, cancelled, or are the saved note. */
export function keepNoteDraft(person: string, line: string, text: string | null): void {
  if (text === null) drafts.delete(keyOf(person, line))
  else drafts.set(keyOf(person, line), text)
}

/** Forgets every draft: at sign-out, and between tests. */
export function forgetNoteDrafts(): void {
  drafts.clear()
}

onSignOut(forgetNoteDrafts)
