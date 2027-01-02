/**
 * My words in the thank-you email that the server doesn't have yet, kept in the browser (PLAN-V41
 * T3-4: "a changed draft is never lost"; DESIGN.md "Actions and forms"). A refresh, a closed tab or
 * a failed save keeps them, and the boxes show them again, and save them, when the email opens.
 *
 * By draft, which is one person's, so on a shared browser nobody sees another person's words. Gone
 * once the server has them. Only the newest 8 drafts. A browser that blocks storage keeps them while
 * the page is open.
 */
const STORAGE_KEY = 'meetings.thank-you-unsaved'
const MOST_DRAFTS = 8

/** The email's two boxes. */
export interface EmailText {
  subject: string
  body: string
}
export type EmailPart = keyof EmailText
export const EMAIL_PARTS = ['subject', 'body'] as const satisfies readonly EmailPart[]

type Kept = Record<string, Partial<EmailText>>

function read(): Kept {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')
    return parsed !== null && typeof parsed === 'object' ? (parsed as Kept) : {}
  } catch {
    return {} // storage is blocked, or the entry isn't ours
  }
}

function write(kept: Kept): void {
  const newest = Object.entries(kept)
    .filter(([, words]) => Object.keys(words).length > 0)
    .slice(-MOST_DRAFTS)
  try {
    if (newest.length === 0) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(Object.fromEntries(newest)))
  } catch {
    // Storage is blocked or full: the boxes hold the words while they are open.
  }
}

/** What is kept for a draft, by box. Empty: the server has everything. */
export function keptWords(id: string): Partial<EmailText> {
  const kept = read()[id] ?? {}
  return Object.fromEntries(
    EMAIL_PARTS.flatMap((part) => (typeof kept[part] === 'string' ? [[part, kept[part]]] : [])),
  )
}

/** Keeps a box's words until the server has them. Null: there are none of mine to keep. */
export function keepWords(id: string, part: EmailPart, text: string | null): void {
  const { [id]: before, ...others } = read()
  const { [part]: _gone, ...words } = before ?? {}
  // The newest draft is the last one.
  write({ ...others, [id]: text === null ? words : { ...words, [part]: text } })
}

/** The server has these words: they go, unless newer ones were typed since. */
export function forgetWords(id: string, held: Partial<EmailText>): void {
  const kept = keptWords(id)
  for (const part of EMAIL_PARTS) {
    if (kept[part] !== undefined && kept[part] === held[part]) keepWords(id, part, null)
  }
}
