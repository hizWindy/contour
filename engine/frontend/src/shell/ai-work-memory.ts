/**
 * What this browser tab remembers of a person's AI work, for the "done" notice (PLAN-V31 T2-4,
 * choice 20): "Deal review ready: Northwind".
 *
 * - **Only work seen running.** A task this tab saw running, then sees ready or failed, gets a
 *   notice. One that was already over when the tab first asked never does.
 * - **Only on another page.** The task's own page shows its end itself, so there is no notice
 *   there: the page of its link, and for call prep the Companies list too, where its panel opens.
 *   A link with a query opens something on its page, like a panel. Its own page is then that whole
 *   address: with the panel closed again, the notice comes (PLAN-V41 T3-9). A task that ends while
 *   its page is open is settled then, and never told later.
 * - **Once per task,** even after a reload: the ids told are kept in `sessionStorage` (this tab
 *   only), and so are the tasks seen running, so one that ends during a reload is still told.
 * - **A task that drops out of the list** while it was running is waited for a while
 *   (`MISSING_FOR_MS`): a research leaves the list between its run's end and its report being
 *   filled, then comes back as ready.
 *
 * Each person has their own entry, by their account's id ("everyone" with sign-in off). Blocked
 * storage keeps it in memory for the page's life. One store per query client, as the connection
 * state is (`api/connection.ts`), so a new client (a reload, a test) starts from the storage.
 */
import type { QueryClient } from '@tanstack/react-query'
import type { AiWorkItem } from '@/api/hooks/ai-work'

/** How long a task seen running may be missing from the list before it is let go. */
export const MISSING_FOR_MS = 2 * 60_000

/** The most notices kept: far more than 10 minutes of anyone's work. */
const TOLD_MOST = 100

const STORE = 'contour.ai-work'

export interface WorkMemory {
  /** The tasks seen running, by id, with when they were last seen (ms since 1970). */
  running: Record<string, number>
  /** The tasks already told, oldest first. */
  told: string[]
}

function empty(): WorkMemory {
  return { running: {}, told: [] }
}

function storageKey(who: string): string {
  return `${STORE}.${who}`
}

/** What a tab kept, checked: anything it can't read is left out. */
function parse(raw: string | null): WorkMemory {
  if (raw === null) return empty()
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null) return empty()
    const { running, told } = value as Record<string, unknown>
    const kept = empty()
    if (typeof running === 'object' && running !== null) {
      for (const [id, at] of Object.entries(running)) {
        if (typeof at === 'number' && Number.isFinite(at)) kept.running[id] = at
      }
    }
    if (Array.isArray(told)) {
      kept.told = told.filter((id): id is string => typeof id === 'string').slice(-TOLD_MOST)
    }
    return kept
  } catch {
    return empty()
  }
}

function read(who: string): WorkMemory {
  try {
    return parse(window.sessionStorage.getItem(storageKey(who)))
  } catch {
    return empty() // storage blocked: this page's memory only
  }
}

function keep(who: string, memory: WorkMemory): void {
  try {
    window.sessionStorage.setItem(storageKey(who), JSON.stringify(memory))
  } catch {
    // Storage blocked or full: the page still remembers until it reloads.
  }
}

/** A path with no query, hash or last slash, as the browser's address reads it. */
function pathOf(address: string): string {
  const path = address.split(/[?#]/, 1)[0] ?? ''
  const trimmed = path.length > 1 ? path.replace(/\/+$/, '') : path
  try {
    return decodeURIComponent(trimmed)
  } catch {
    return trimmed
  }
}

/** What an address asks its page for, after the "?". */
function queryOf(address: string): URLSearchParams {
  return new URLSearchParams(/\?([^#]*)/.exec(address)?.[1] ?? '')
}

/** Call prep opens in a panel beside the Companies list too, not only on the company's page. */
const ALSO_SHOWN_ON: Partial<Record<AiWorkItem['kind'], readonly string[]>> = {
  call_prep: ['/companies'],
}

/** True when this address has open what one value of a task's link opens. */
function hasOpen(here: URLSearchParams, name: string, value: string): boolean {
  if (here.getAll(name).includes(value)) return true
  // Card coding opened from the menu shows its newest month, and its address names none.
  if (name === 'month') return !here.has(name)
  // A booked meeting's own panel in Calendar shows its thank-you email too, as "How did it go?"
  // does (`apps/calendar/address.ts`).
  return name === 'follow_up' && here.get('meeting') === `booking:${value}`
}

/**
 * True when the page open now shows the task: its own page. `address` is the whole one, as
 * "/calendar?look=board&follow_up=...". It may have more in it than the task's link has.
 */
export function onItsPage(item: Pick<AiWorkItem, 'kind' | 'link'>, address: string): boolean {
  const path = pathOf(address)
  if ((ALSO_SHOWN_ON[item.kind] ?? []).includes(path)) return true
  const here = queryOf(address)
  return (
    path === pathOf(item.link) &&
    [...queryOf(item.link)].every(([name, value]) => hasOpen(here, name, value))
  )
}

export interface Settled {
  memory: WorkMemory
  /** The tasks to tell about now, in the list's order. */
  tell: AiWorkItem[]
}

/**
 * Reads one answer of the list. A running task is noted, with `seenAt`. A task seen running that
 * is now ready or failed is settled: told when `address` isn't its page and it was never told
 * before, else let go quietly. A task missing from the answer for longer than `MISSING_FOR_MS` is
 * let go too.
 */
export function settle(
  memory: WorkMemory,
  items: readonly AiWorkItem[],
  seenAt: number,
  address: string,
): Settled {
  const running = { ...memory.running }
  const told = [...memory.told]
  const tell: AiWorkItem[] = []
  const listed = new Set<string>()
  for (const item of items) {
    listed.add(item.id)
    if (item.status === 'running') {
      running[item.id] = seenAt
      continue
    }
    if (!(item.id in running)) continue // never seen running here
    delete running[item.id]
    if (told.includes(item.id) || onItsPage(item, address)) continue
    told.push(item.id)
    tell.push(item)
  }
  for (const [id, at] of Object.entries(running)) {
    if (!listed.has(id) && seenAt - at > MISSING_FOR_MS) delete running[id]
  }
  return { memory: { running, told: told.slice(-TOLD_MOST) }, tell }
}

/** True while a task seen running is missing from the list, for `MISSING_FOR_MS` at most. */
export function stillMissing(
  memory: WorkMemory,
  items: readonly AiWorkItem[],
  now: number,
): boolean {
  const listed = new Set(items.map((item) => item.id))
  return Object.entries(memory.running).some(
    ([id, at]) => !listed.has(id) && now - at <= MISSING_FOR_MS,
  )
}

/** Each person's memory, for one query client: read from the tab's storage the first time. */
class WorkMemories {
  private readonly byWho = new Map<string, WorkMemory>()

  get(who: string): WorkMemory {
    let memory = this.byWho.get(who)
    if (memory === undefined) {
      memory = read(who)
      this.byWho.set(who, memory)
    }
    return memory
  }

  set(who: string, memory: WorkMemory): void {
    this.byWho.set(who, memory)
    keep(who, memory)
  }
}

const stores = new WeakMap<QueryClient, WorkMemories>()

function memoriesOf(client: QueryClient): WorkMemories {
  let memories = stores.get(client)
  if (memories === undefined) {
    memories = new WorkMemories()
    stores.set(client, memories)
  }
  return memories
}

/** Settles one answer for `who` and keeps the result. Gives the tasks to tell about now. */
export function settleAnswer(
  client: QueryClient,
  who: string,
  items: readonly AiWorkItem[],
  seenAt: number,
  address: string,
): AiWorkItem[] {
  const memories = memoriesOf(client)
  const before = memories.get(who)
  const { memory, tell } = settle(before, items, seenAt, address)
  if (JSON.stringify(memory) !== JSON.stringify(before)) memories.set(who, memory)
  return tell
}

/** True while a task `who` saw running is missing from `items`: keep asking. */
export function missingYet(
  client: QueryClient,
  who: string,
  items: readonly AiWorkItem[],
  now: number,
): boolean {
  return stillMissing(memoriesOf(client).get(who), items, now)
}
