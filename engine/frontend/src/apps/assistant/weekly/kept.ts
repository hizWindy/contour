/**
 * The words of an answer that the server doesn't have yet, kept in the browser (PLAN-V35 T5-2:
 * "save as you go without losing words"; DESIGN.md "Actions and forms": a note being written is
 * kept in the browser until the server has it). A refresh, a closed tab or a failed save keeps
 * them, and the page shows them again, as not saved, when the report opens.
 *
 * - **By report and answer.** A report is one person's, so on a shared browser nobody is shown
 *   another person's words.
 * - **With what the box showed before them** (`from`, PLAN-V41 T3-6). AI may add a line to the box
 *   while these words wait here. The save then says what the person had seen, so that line waits
 *   beside the box instead of being lost.
 * - **Gone once saved:** the entry is dropped when the server keeps the words, and the whole
 *   report's when it is sent. Words typed here after it was sent from another tab or a phone stay
 *   (PLAN-V41 T3-9): the sent report shows them, to copy.
 * - **Another tab hears of it** (`onSavedElsewhere`, PLAN-V41 T3-9): an entry that goes is an answer
 *   the server has, so the same report open in two tabs reads it again.
 * - **Small:** the newest 8 reports. A browser that blocks storage keeps the words only while the
 *   page is open (every read and write is in try/catch).
 */
import type { WeeklyAnswerKey } from '@/api/hooks/weekly-reports'

const STORAGE_KEY = 'assistant.weekly-report-unsaved'
const MOST_REPORTS = 8

/** An answer's words, and what its box showed before them. */
export interface KeptAnswer {
  text: string
  from: string
}

/** An answer kept before PLAN-V41 is its words alone. */
type Saved = KeptAnswer | string
type Kept = Record<string, Partial<Record<WeeklyAnswerKey, Saved>>>

/**
 * This page's own copy, used only while the browser's storage can't be read or written. While
 * storage works it is the one copy, so words another tab saved (and dropped) never come back.
 */
let inMemory: Kept = {}
let blocked = false

function read(): Kept {
  if (blocked) return inMemory
  let raw: string | null
  try {
    raw = window.localStorage.getItem(STORAGE_KEY)
  } catch {
    blocked = true
    return inMemory
  }
  if (raw === null) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Kept)
      : {}
  } catch {
    // Not ours, or cut short: nothing is kept.
    return {}
  }
}

function write(kept: Kept): void {
  // The newest reports stay: a key added last is last.
  const ids = Object.keys(kept)
  const trimmed: Kept = {}
  for (const id of ids.slice(-MOST_REPORTS)) {
    const answers = kept[id]
    if (answers && Object.keys(answers).length > 0) trimmed[id] = answers
  }
  inMemory = trimmed
  try {
    if (Object.keys(trimmed).length === 0) window.localStorage.removeItem(STORAGE_KEY)
    else window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed))
    blocked = false
  } catch {
    // Storage is blocked or full: this page's own copy holds the words.
    blocked = true
  }
}

/** What is kept for an answer, or null: the server has everything. */
export function keptAnswer(reportId: string, key: WeeklyAnswerKey): KeptAnswer | null {
  const saved = read()[reportId]?.[key]
  // Words alone: what their box showed isn't known, so none of AI's lines count as seen.
  if (typeof saved === 'string') return { text: saved, from: '' }
  return typeof saved?.text === 'string' && typeof saved.from === 'string' ? saved : null
}

/** Keeps the words of an answer until the server has them. `from`: what its box showed before. */
export function keepText(reportId: string, key: WeeklyAnswerKey, text: string, from: string): void {
  const kept = read()
  const { [reportId]: before, ...others } = kept
  write({ ...others, [reportId]: { ...before, [key]: { text, from } } })
}

/** The server has this answer: nothing is kept for it. */
export function forgetText(reportId: string, key: WeeklyAnswerKey): void {
  const kept = read()
  const before = kept[reportId]
  if (!before || !(key in before)) return
  const { [key]: _gone, ...answers } = before
  write({ ...kept, [reportId]: answers })
}

/** How many answers a stored value holds. */
function countOf(raw: string | null): number {
  try {
    const kept: unknown = JSON.parse(raw ?? '{}')
    return Object.values(kept as Kept).reduce((sum, one) => sum + Object.keys(one).length, 0)
  } catch {
    return 0 // not ours, or cut short
  }
}

/**
 * Runs `look` once another tab of this browser has saved an answer: fewer are kept than before.
 * A word typed there isn't news yet. The browser never tells the tab that wrote.
 */
export function onSavedElsewhere(look: () => void): () => void {
  const onStorage = (event: StorageEvent): void => {
    if (event.key === STORAGE_KEY && countOf(event.newValue) < countOf(event.oldValue)) look()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener('storage', onStorage)
  }
}

/** The report is sent: nothing of it is kept. */
export function forgetReport(reportId: string): void {
  const kept = read()
  if (!(reportId in kept)) return
  const { [reportId]: _gone, ...others } = kept
  write(others)
}
