/**
 * What the meeting screen still has to send (PLAN-V38 choice 25, "Nothing said is lost"): each
 * note, and each move with its mark, kept in this browser until the server has it.
 *
 * - **Kept as it is made.** An entry is written to the browser's storage before it is sent, so a
 *   dropped network, a closed tab or a reload never loses it: the screen sends it when it opens
 *   again. A browser that refuses storage keeps it while the page is open.
 * - **Sent in order, one at a time of each kind.** Notes go one after another, and so do moves,
 *   but a note that waits for AI to read it never holds up a move.
 * - **Sent again with the same key.** A note keeps its `client_key`, so the server saves it once
 *   however often it comes; a move names the step to show, so two land on one step.
 * - **When the network drops** (offline, or the server out of reach), the kind waits: for the
 *   browser's "online", or 10 seconds. A slow answer tries again sooner: the server has the note,
 *   and AI may still be reading it.
 * - **A refusal** (the meeting ended, a blank note) keeps a note with the server's words until the
 *   chair removes it; a move is dropped, and the screen reads the meeting again.
 * - **Each person's own.** The entry is under the person's id and the meeting's, so on a shared
 *   computer the next person never sends the last one's notes. Another meeting's entry is
 *   removed when a meeting opens: only one is ever open, so an older one can't be sent.
 *
 * Plain code, with the sending handed in, so the tests drive it without a page.
 */
import type { StepMark } from './api'

export interface Refused {
  title: string
  detail: string | null
}

export interface OutNote {
  kind: 'note'
  /** The note's `client_key`. */
  key: string
  body: string
  projectId: string | null
  /** When it was made, as the clock's ms. */
  at: number
  /** The server refused it, with why. */
  refused: Refused | null
}

export interface OutStep {
  kind: 'step'
  key: string
  atStep: number
  /** The project to mark, with `mark`. */
  projectId: string | null
  mark: StepMark | null
  at: number
}

export type OutEntry = OutNote | OutStep
export type OutKind = OutEntry['kind']

export interface OutboxSnapshot {
  entries: readonly OutEntry[]
  /** Notes the chair closed on this screen: a kept note handled by hand, or "OK". */
  dismissed: readonly string[]
  /** Keys on their way now. */
  sending: readonly string[]
  /** The network is down: what waits is saved here. */
  offline: boolean
}

const PREFIX = 'strategy-meeting.outbox'

/** Where a person's entry for a meeting is kept. With sign-in off, `owner` is null. */
export function outboxKey(owner: string | null, meetingId: string): string {
  return `${PREFIX}.${owner ?? 'anyone'}.${meetingId}`
}

/** A note's `client_key`: letters, digits and dashes, as the server takes it. */
export function noteKey(): string {
  return `n-${crypto.randomUUID()}`
}

function isEntry(value: unknown): value is OutEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Record<string, unknown>
  if (typeof entry.key !== 'string' || typeof entry.at !== 'number') return false
  if (entry.kind === 'note') return typeof entry.body === 'string'
  return entry.kind === 'step' && typeof entry.atStep === 'number'
}

function readStored(
  storage: Storage | null,
  key: string,
): Pick<OutboxSnapshot, 'entries' | 'dismissed'> {
  try {
    const raw = storage?.getItem(key)
    if (!raw) return { entries: [], dismissed: [] }
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null) return { entries: [], dismissed: [] }
    const stored = parsed as { entries?: unknown; dismissed?: unknown }
    return {
      entries: Array.isArray(stored.entries) ? stored.entries.filter(isEntry) : [],
      dismissed: Array.isArray(stored.dismissed)
        ? stored.dismissed.filter((id): id is string => typeof id === 'string')
        : [],
    }
  } catch {
    return { entries: [], dismissed: [] }
  }
}

/** Removes the person's entries for other meetings: they ended, so nothing in them can go. */
export function forgetOtherMeetings(
  storage: Storage | null,
  owner: string | null,
  meetingId: string,
): void {
  if (!storage) return
  try {
    const mine = `${PREFIX}.${owner ?? 'anyone'}.`
    const keep = outboxKey(owner, meetingId)
    const old: string[] = []
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index)
      if (key?.startsWith(mine) && key !== keep) old.push(key)
    }
    for (const key of old) storage.removeItem(key)
  } catch {
    // Storage refused: nothing to clean.
  }
}

type Listener = () => void

/** One meeting's entries for one person, in the browser's storage. */
export class Outbox {
  private snapshot: OutboxSnapshot
  private readonly listeners = new Set<Listener>()
  private readonly key: string
  private readonly storage: Storage | null

  constructor(key: string, storage: Storage | null) {
    this.key = key
    this.storage = storage
    this.snapshot = { ...readStored(storage, key), sending: [], offline: false }
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): OutboxSnapshot => this.snapshot

  private set(change: Partial<OutboxSnapshot>, save: boolean): void {
    this.snapshot = { ...this.snapshot, ...change }
    if (save) {
      try {
        const { entries, dismissed } = this.snapshot
        if (entries.length === 0 && dismissed.length === 0) this.storage?.removeItem(this.key)
        else this.storage?.setItem(this.key, JSON.stringify({ entries, dismissed }))
      } catch {
        // Storage refused: the page keeps it while it is open.
      }
    }
    for (const listener of this.listeners) listener()
  }

  add(entry: OutEntry): void {
    this.set({ entries: [...this.snapshot.entries, entry] }, true)
  }

  /**
   * A move. A move still to send that only names a step is dropped: this one names the step to
   * show now, so the server needs only the moves that mark a project.
   */
  move(entry: OutStep): void {
    const { entries, sending } = this.snapshot
    const kept = entries.filter(
      (one) => !(one.kind === 'step' && one.mark === null && !sending.includes(one.key)),
    )
    this.set({ entries: [...kept, entry] }, true)
  }

  remove(key: string): void {
    if (!this.snapshot.entries.some((entry) => entry.key === key)) return
    this.set({ entries: this.snapshot.entries.filter((entry) => entry.key !== key) }, true)
  }

  refuse(key: string, why: Refused): void {
    this.set(
      {
        entries: this.snapshot.entries.map((entry) =>
          entry.key === key && entry.kind === 'note' ? { ...entry, refused: why } : entry,
        ),
      },
      true,
    )
  }

  dismiss(noteId: string): void {
    if (this.snapshot.dismissed.includes(noteId)) return
    this.set({ dismissed: [...this.snapshot.dismissed, noteId] }, true)
  }

  setSending(key: string, on: boolean): void {
    const others = this.snapshot.sending.filter((one) => one !== key)
    this.set({ sending: on ? [...others, key] : others }, false)
  }

  setOffline(offline: boolean): void {
    if (this.snapshot.offline !== offline) this.set({ offline }, false)
  }

  /** What still has to go: every entry but a note the server refused. */
  waiting(): number {
    return this.snapshot.entries.filter((entry) => !(entry.kind === 'note' && entry.refused)).length
  }

  /**
   * Resolves once nothing is left to send, as End meeting needs: a note or a mark still here
   * would be lost by ending first. Rejects when `signal` aborts.
   */
  whenSent(signal?: AbortSignal): Promise<void> {
    return new Promise((resolve, reject) => {
      let unsubscribe = (): void => undefined
      const check = (): void => {
        if (this.waiting() > 0) return
        unsubscribe()
        resolve()
      }
      signal?.addEventListener('abort', () => {
        unsubscribe()
        reject(new DOMException('Stopped', 'AbortError'))
      })
      unsubscribe = this.subscribe(check)
      check()
    })
  }

  /** The next entry of a kind to send: the oldest one the server hasn't refused. */
  next(kind: OutKind): OutEntry | null {
    return (
      this.snapshot.entries.find(
        (entry) => entry.kind === kind && !(entry.kind === 'note' && entry.refused),
      ) ?? null
    )
  }
}

/** How one send went. */
export type Outcome =
  | { kind: 'sent' }
  /** Not now: the network is down (`offline`), or the server was slow or busy. */
  | { kind: 'later'; offline: boolean; soon: boolean }
  /** The server said no: a note keeps why, a move goes. */
  | { kind: 'refused'; why: Refused }

/** The wait before trying again, after the network dropped or the server was busy. */
export const RETRY_MS = 10_000
/** After a slow answer: the server has the note, so ask again soon. */
export const RETRY_SOON_MS = 3_000

/** Sends an outbox's entries, each kind in order. Start it with `pump`, end it with `stop`. */
export class OutboxSender {
  private readonly busy: Record<OutKind, boolean> = { note: false, step: false }
  private readonly waitUntil: Record<OutKind, number> = { note: 0, step: 0 }
  private timer: ReturnType<typeof setTimeout> | null = null
  private stopped = false
  private readonly outbox: Outbox
  private readonly send: (entry: OutEntry) => Promise<Outcome>
  private readonly now: () => number

  constructor(
    outbox: Outbox,
    send: (entry: OutEntry) => Promise<Outcome>,
    now: () => number = Date.now,
  ) {
    this.outbox = outbox
    this.send = send
    this.now = now
  }

  /** Sends the next entry of each kind that isn't on its way or waiting. */
  pump = (): void => {
    if (this.stopped) return
    for (const kind of ['step', 'note'] as const) {
      if (this.busy[kind] || this.now() < this.waitUntil[kind]) continue
      const entry = this.outbox.next(kind)
      if (entry) this.go(kind, entry)
    }
  }

  /** The browser is back online: everything waiting goes now. */
  online = (): void => {
    this.waitUntil.note = 0
    this.waitUntil.step = 0
    this.pump()
  }

  stop(): void {
    this.stopped = true
    if (this.timer !== null) clearTimeout(this.timer)
    this.timer = null
  }

  private go(kind: OutKind, entry: OutEntry): void {
    this.busy[kind] = true
    this.outbox.setSending(entry.key, true)
    void this.send(entry)
      .catch((): Outcome => ({ kind: 'later', offline: false, soon: false }))
      .then((outcome) => {
        // The kind stays busy until the entry is settled: each change wakes `pump`, which would
        // otherwise send the same entry again before it is removed.
        if (!this.stopped) {
          if (outcome.kind === 'sent') {
            this.outbox.setOffline(false)
            this.outbox.remove(entry.key)
          } else if (outcome.kind === 'refused') {
            if (entry.kind === 'note') this.outbox.refuse(entry.key, outcome.why)
            else this.outbox.remove(entry.key)
          } else {
            this.outbox.setOffline(outcome.offline)
            this.later(kind, outcome.soon ? RETRY_SOON_MS : RETRY_MS)
          }
        }
        this.busy[kind] = false
        this.outbox.setSending(entry.key, false)
        this.pump()
      })
  }

  /** The kind waits `ms`; one timer wakes the sender for the first kind due. */
  private later(kind: OutKind, ms: number): void {
    this.waitUntil[kind] = this.now() + ms
    if (this.timer !== null) clearTimeout(this.timer)
    const now = this.now()
    const lefts = [this.waitUntil.note - now, this.waitUntil.step - now].filter((left) => left > 0)
    this.timer = setTimeout(
      () => {
        this.timer = null
        this.pump()
      },
      lefts.length > 0 ? Math.min(...lefts) : ms,
    )
  }
}
