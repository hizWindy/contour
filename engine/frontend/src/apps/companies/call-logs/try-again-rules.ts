/**
 * What the Try again tab works out from the server's list (PLAN-V41 T3-1): its two groups, a row's
 * place in them, what each button needs, and the two tasks a row can make. Plain code, so each rule
 * is tested without a screen (`try-again-rules.test.ts`).
 *
 * - **The order is the server's** (choice 33): good to ring right now first, then an open deal or My
 *   accounts, then the newest call. Each person shows once, also when two pages of the list were
 *   read at different moments and both name them.
 * - **Log a call** needs to know the company. Someone whose company HubSpot doesn't say opens the
 *   panel at its company list instead.
 * - **Later** is a call task, and **Add email task** an email one: a HubSpot task, drafted here with
 *   no AI, for the rep to check and send in the Assistant's card. Neither shows for a company that
 *   isn't in HubSpot yet, which can't have a task. With no company, the card asks for it. The row's
 *   key goes with the draft, so the row says "Task added" once HubSpot has it (`tasks-added.ts`).
 */
import { newIdempotencyKey } from '@/api/client'
import type { StopTryingIn, TryAgain, TryAgainItem } from '@/api/hooks/try-again'
import { NO_COMPANY, type TaskDraft } from '@/apps/assistant/card/draft'
import { followUpWithWords } from '@/apps/assistant/card/words'
import { dueDateText, nextWorkingDay } from '@/lib/due-date'
import { melbourneDate } from '@/lib/format'
import type { LogTarget } from './log-call'
import { emailWords, nameOf } from './try-again-words'

/** A Lead Finder company that isn't in HubSpot yet: `lead:<id>`. */
const LEAD = 'lead:'

/** Everyone on the pages that are in, in the server's order, each once. */
export function peopleOf(pages: readonly Pick<TryAgain, 'items'>[]): TryAgainItem[] {
  const people = new Map<string, TryAgainItem>()
  for (const item of pages.flatMap((page) => page.items)) {
    if (!people.has(item.key)) people.set(item.key, item)
  }
  return [...people.values()]
}

export interface TryAgainGroup {
  id: 'now' | 'another'
  items: TryAgainItem[]
}

/** "Good time now", then "Another time". A group with nobody is left out. */
export function groupsOf(people: readonly TryAgainItem[]): TryAgainGroup[] {
  const groups: TryAgainGroup[] = [
    { id: 'now', items: people.filter((item) => item.good_now) },
    { id: 'another', items: people.filter((item) => !item.good_now) },
  ]
  return groups.filter((group) => group.items.length > 0)
}

/**
 * Where the active mark goes when its row has left: the next one that is still there, else the one
 * before, else nowhere. `before` is the list while the row was still on it.
 */
export function neighbourOf(
  before: readonly string[],
  now: readonly string[],
  id: string,
): string | null {
  const place = before.indexOf(id)
  if (place === -1) return null
  const here = new Set(now)
  const after = before.slice(place + 1).find((one) => here.has(one))
  const earlier = before.slice(0, place).filter((one) => here.has(one))
  return after ?? earlier.at(-1) ?? null
}

/** Who to stop ringing: the row's contact, or its company when the call named nobody. */
export function stopOf(item: TryAgainItem): StopTryingIn {
  return item.contact_id ? { contact_id: item.contact_id } : { company_key: item.company_key }
}

/** What Log a call opens on: the company, with the person picked. Null: the company isn't known. */
export function logTargetOf(item: TryAgainItem): LogTarget | null {
  if (item.company_key === null || item.company_name === null) return null
  return {
    companyKey: item.company_key,
    companyName: item.company_name,
    person:
      item.contact_id !== null && item.person_name !== null
        ? { id: item.contact_id, name: item.person_name, title: item.person_title }
        : null,
  }
}

/** A task needs a company in HubSpot. With none known, the card asks the rep to pick it. */
export function canHaveTask(item: Pick<TryAgainItem, 'company_key'>): boolean {
  return item.company_key?.startsWith(LEAD) !== true
}

/** The Assistant's task card, filled in, as Reporting's "Draft a follow-up" fills it. */
function taskDraft(
  item: TryAgainItem,
  { subject, kind }: Pick<TaskDraft, 'subject' | 'kind'>,
  by: string | null,
  now: Date,
): TaskDraft {
  const due = nextWorkingDay(melbourneDate(now))
  const when = dueDateText(due)
  return {
    key: newIdempotencyKey(),
    by,
    readBack: '',
    unsure: null,
    spoken: false,
    // No AI read anything: the card says its read-back from the boxes from the start.
    edited: true,
    startedAt: now.toISOString(),
    action: 'task',
    company:
      item.company_key !== null && item.company_name !== null
        ? { ...NO_COMPANY, found: { key: item.company_key, name: item.company_name } }
        : NO_COMPANY,
    subject,
    when,
    whenStart: when,
    due,
    kind,
    forWhom: null,
    body: item.words,
    tryAgainRow: item.key,
  }
}

/** "Later": a call task, "Follow up with Jo Sample", due the next working day. */
export function laterDraft(item: TryAgainItem, by: string | null, now = new Date()): TaskDraft {
  return taskDraft(item, { subject: followUpWithWords(nameOf(item)), kind: 'call' }, by, now)
}

/** "Add email task", after enough tries: "Email Jo Sample", due the next working day. */
export function emailDraft(item: TryAgainItem, by: string | null, now = new Date()): TaskDraft {
  return taskDraft(item, { subject: emailWords(nameOf(item)), kind: 'email' }, by, now)
}
