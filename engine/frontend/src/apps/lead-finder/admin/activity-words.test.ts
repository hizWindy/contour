/**
 * The Activity page's words for a changed account (PLAN-V26 T3-3). Live voice is paid by the
 * minute, so a change to a person's switch is named, like any other field (PLAN-V28 T1-1; found
 * by merge v28's review).
 */
import { describe, expect, it } from 'vitest'
import type { SignInItem } from '@/api/hooks/activity'
import { eventFacts, eventWords } from './activity-words'

function changed(details: SignInItem['details']): SignInItem {
  return {
    id: 1,
    at: '2026-11-25T09:00:00Z',
    event: 'account_changed',
    ip: null,
    device: null,
    details,
  }
}

describe("the Activity page's words for a changed account", () => {
  it('names the live voice switch', () => {
    expect(eventWords(changed({ fields: ['live_voice'], live_voice: true }))).toBe(
      'Changed: live voice',
    )
  })

  it("names a new department, which sets the person's ticks", () => {
    expect(eventWords(changed({ fields: ['department'] }))).toBe('Changed: department')
  })

  it('names it with the other fields, in the order the log keeps', () => {
    expect(eventWords(changed({ fields: ['live_voice', 'position'] }))).toBe(
      'Changed: live voice, position',
    )
  })
})

describe("the Activity page's words for an Outlook calendar (PLAN-V35 T6-2)", () => {
  it('says the person connected their Outlook calendar', () => {
    const line = changed({ fields: ['outlook_calendar'], outlook: 'connected' })
    expect(eventWords(line)).toBe('Outlook calendar connected')
    // They did it themselves: no "By" line.
    expect(eventFacts(line)).toEqual([])
  })

  it('says it was disconnected, and by which admin', () => {
    const line = changed({
      fields: ['outlook_calendar'],
      outlook: 'disconnected',
      admin_name: 'Pat Sample',
      admin_device: 'Chrome on Windows',
      admin_ip: '203.0.113.7',
    })
    expect(eventWords(line)).toBe('Outlook calendar disconnected')
    expect(eventFacts(line)).toEqual(['By Pat Sample', 'Chrome on Windows, 203.0.113.7'])
  })

  it('names the calendar as a changed field when the log does not say which way', () => {
    expect(eventWords(changed({ fields: ['outlook_calendar'] }))).toBe('Changed: Outlook calendar')
    expect(eventWords(changed({ fields: ['outlook_calendar'], outlook: 'toString' }))).toBe(
      'Changed: Outlook calendar',
    )
    expect(
      eventWords(changed({ fields: ['outlook_calendar', 'role'], outlook: 'connected' })),
    ).toBe('Changed: Outlook calendar, role')
  })
})

describe("the Activity page's words for invites (PLAN-V37 Part 1)", () => {
  const line = (event: string, details: SignInItem['details']): SignInItem => ({
    ...changed(details),
    event,
  })

  it('says an invite went, or that its email did not', () => {
    expect(eventWords(line('invite_sent', { emailed: true, again: false }))).toBe('Invite sent')
    expect(eventWords(line('invite_sent', { emailed: false }))).toBe(
      "Invite made, the email didn't go",
    )
  })

  it('says the person joined with the link, and when the link was copied', () => {
    expect(eventWords(line('invite_used', {}))).toBe('Joined with the invite link')
    expect(eventWords(changed({ fields: [], looked_at: 'invite_link' }))).toBe('Invite link copied')
  })

  it('says a wrong invite link apart from a wrong password', () => {
    expect(eventWords(line('sign_in_failed', { reason: 'unknown_invite' }))).toBe(
      'An invite link that matches no one',
    )
    expect(eventWords(line('sign_in_failed', {}))).toBe('Wrong password')
  })
})

describe("the Activity page's words for Delete (PLAN-V37 Part 2)", () => {
  it('says a person was deleted or restored, and by whom', () => {
    const deleted: SignInItem = {
      ...changed({ admin_name: 'Pat Sample', was_active: true }),
      event: 'account_deleted',
    }
    expect(eventWords(deleted)).toBe('Deleted')
    expect(eventFacts(deleted)).toContain('By Pat Sample')
    expect(eventWords({ ...changed({}), event: 'account_restored' })).toBe('Restored')
  })
})
