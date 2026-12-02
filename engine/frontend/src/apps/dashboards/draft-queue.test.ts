/**
 * "Draft all" for follow-ups (`draft-queue.ts`, PLAN-V30 choice 24): the Assistant's card shows one
 * draft at a time. The next opens only after the rep sends the one before (its hold starts);
 * closing a card, or another card taking its place, stops the turns and says where. Nothing is
 * sent here: the card sends, after its hold. Made-up names only.
 */
import { afterEach, describe, expect, it } from 'vitest'
import { keepCardDraft } from '@/apps/assistant/card/drafts'
import { closeCard, openCard, openedCard, type CardRequest } from '@/apps/assistant/card/store'
import { cardChanged, startDrafts, stopDrafts } from './draft-queue'
import { followUpDraft } from './drafts'
import { FOLLOW_UP_ROWS } from './fixtures'

const NOW = new Date('2026-12-02T21:00:00Z')

function drafts() {
  return FOLLOW_UP_ROWS.map((row) => followUpDraft(row, 'u-1', NOW))
}

/** The card the store holds now, as the page's effect hands it on. */
function changed(): string | null {
  return cardChanged(openedCard())
}

function openName(): string | undefined {
  const request: CardRequest | null = openedCard()
  return request?.kind === 'draft' && request.draft.action === 'task'
    ? request.draft.company.found?.name
    : undefined
}

/** What the card does on Send: keeps the draft as holding, then closes. */
function send(): void {
  const request = openedCard()
  if (request?.kind !== 'draft') throw new Error('no draft open')
  keepCardDraft(request.draft, true)
  closeCard()
}

/** What the card does on Esc or Close: keeps the draft, not holding, then closes. */
function close(): void {
  const request = openedCard()
  if (request?.kind !== 'draft') throw new Error('no draft open')
  keepCardDraft(request.draft)
  closeCard()
}

afterEach(() => {
  stopDrafts()
  closeCard()
  window.localStorage.clear()
})

describe('Draft all for follow-ups', () => {
  it('opens the first card at once, and the next only after each send', () => {
    startDrafts(drafts())
    expect(openName()).toBe('Sample Logistics Pty Ltd')
    expect(changed()).toBeNull() // seen open

    send()
    expect(changed()).toBeNull()
    expect(openName()).toBe('Northwind')
    expect(changed()).toBeNull()

    send()
    expect(changed()).toBeNull()
    expect(openName()).toBe('Sample Systems')
    expect(changed()).toBeNull()

    send()
    expect(changed()).toBeNull()
    expect(openedCard()).toBeNull() // the end: nothing more opens
    expect(changed()).toBeNull()
  })

  it('stops when a card is closed without a send, and says where', () => {
    startDrafts(drafts())
    changed()
    send()
    changed()
    expect(openName()).toBe('Northwind')
    changed()
    close()
    expect(changed()).toBe('Stopped at follow-up 2 of 3. The rest are still on the list.')
    expect(openedCard()).toBeNull()
    // Nothing more happens after.
    expect(changed()).toBeNull()
  })

  it('stops when another card takes the place of its own (a hold’s Undo, or V)', () => {
    startDrafts(drafts())
    changed()
    openCard({ kind: 'empty', action: 'task' })
    expect(changed()).toBe('Stopped at follow-up 1 of 3. The rest are still on the list.')
    expect(openedCard()?.kind).toBe('empty')
  })

  it('waits for its card to show before reading it as gone', () => {
    startDrafts(drafts())
    // The store had no card a moment before the page's effect saw this one.
    expect(cardChanged(null)).toBeNull()
    expect(openName()).toBe('Sample Logistics Pty Ltd')
  })

  it('says nothing when the one draft it had is closed', () => {
    const [only] = drafts()
    if (!only) throw new Error('no draft')
    startDrafts([only])
    changed()
    close()
    expect(changed()).toBeNull()
  })
})
