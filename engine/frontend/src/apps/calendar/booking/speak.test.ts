/**
 * "Speak it" on the booking form (PLAN-V41 T2-9): each spoken line as the boxes it changes, and
 * what the form says then. The lines are in `fixtures-speak.ts`. Every box that a line doesn't
 * name keeps what was typed in it.
 */
import { describe, expect, it } from 'vitest'
import type { AssistantCommand } from '@/api/types'
import { WORKING as BAR_IS_WORKING } from '@/apps/assistant/voice/words'
import { MELBOURNE } from '../fixtures'
import { COMPANY, inMelbourne, JO, SAM, ZOOM_LINK } from './fixtures'
import {
  atCompany,
  BY_HAND,
  JO_NORTH,
  LOGISTICS,
  ONLY_FILLS,
  PRIYA,
  SPOKEN,
  spoken,
  whichPerson,
  withPerson,
} from './fixtures-speak'
import { hear, type Heard } from './speak'
import { filledWords, WORKING } from './speak-words'
import { aboutWith, ABOUT_MAX, fieldsFrom, type BookingFields } from './start'
import { newWhen } from './when'

const NOT_READ = { startsAt: null, zone: MELBOURNE }
const EMPTY = fieldsFrom({ source: 'calendar' })

function heard(...args: Parameters<typeof hear>): Heard {
  const said = hear(...args)
  if ('why' in said) throw new Error(`Nothing was filled in: ${said.why ?? 'no reason'}`)
  return said
}

describe('each spoken line', () => {
  it.each(SPOKEN)('$words', ({ answer, after, says, asks }) => {
    const said = heard(answer, BY_HAND, NOT_READ)

    expect({ ...BY_HAND, ...said.changes }).toEqual({ ...BY_HAND, ...after })
    expect(filledWords(said)).toBe(says)
    expect(said.question?.words).toBe(asks)
    expect(said.empty).toBe(false)
  })

  it('fills the same boxes of an empty form', () => {
    for (const { words, answer, after } of SPOKEN) {
      const said = heard(answer, EMPTY, NOT_READ)
      const typed = BY_HAND.about ?? ''
      const expected: Partial<BookingFields> = { ...after }
      // Only what the form held before is missing: nothing was typed, and no switch was on.
      if (expected.about) expected.about = expected.about.replace(`${typed}\n`, '')
      delete expected.aboutInInvite
      if (answer.booking?.company_id) {
        expected.companyId = answer.booking.company_id
        expected.companyName = answer.company?.found?.name ?? null
      }
      if (answer.booking?.place_kind) expected.placeKind = answer.booking.place_kind
      expect({ ...EMPTY, ...said.changes }, words).toEqual({ ...EMPTY, ...expected })
    }
  })
})

describe('who', () => {
  const jo = spoken({ contact_id: JO.id }, { person: withPerson(JO) })

  it('keeps the company when only a person is said', () => {
    expect(heard(jo, BY_HAND, NOT_READ).changes).toEqual({ contactId: JO.id, who: null })
  })

  it('lets go of the person when another company is said', () => {
    const said = heard(
      spoken({ company_id: LOGISTICS.id }, { company: atCompany(LOGISTICS) }),
      BY_HAND,
      NOT_READ,
    )

    expect(said.changes).toEqual({
      companyId: LOGISTICS.id,
      companyName: LOGISTICS.name,
      contactId: null,
      who: null,
    })
    expect(said.filled).toEqual(['company'])
  })

  it('keeps the person when the same company is said again', () => {
    const again = spoken({ company_id: COMPANY.id }, { company: atCompany(COMPANY) })

    expect(heard(again, BY_HAND, NOT_READ).changes).toEqual({})
    expect(filledWords(heard(again, BY_HAND, NOT_READ))).toBe(
      'Filled in the company. Check it before you book.',
    )
  })

  it('offers each person, with what tells them apart and the company they bring', () => {
    const said = heard(
      spoken(
        { who: 'Jo' },
        {
          person: whichPerson('Jo', [JO, JO_NORTH], COMPANY),
          unsure: 'Which Jo?',
        },
      ),
      EMPTY,
      NOT_READ,
    )

    expect(said.question).toEqual({
      about: 'person',
      words: 'Which Jo?',
      options: [
        {
          id: JO.id,
          name: 'Jo Sample',
          detail: 'Office Manager · Northwind',
          changes: {
            companyId: COMPANY.id,
            companyName: COMPANY.name,
            contactId: JO.id,
            who: null,
          },
        },
        {
          id: JO_NORTH.id,
          name: 'Jo North',
          detail: 'Finance Lead · Northwind',
          changes: {
            companyId: COMPANY.id,
            companyName: COMPANY.name,
            contactId: JO_NORTH.id,
            who: null,
          },
        },
      ],
    })
    // Nobody is invited before one of them is picked.
    expect(said.changes).toEqual({ contactId: null, who: 'Jo' })
    expect(said.filled).toEqual([])
  })

  it('keeps the company of a person found at the one the form holds', () => {
    const said = heard(
      spoken({ who: 'Jo' }, { person: whichPerson('Jo', [JO]), unsure: 'Which Jo?' }),
      BY_HAND,
      NOT_READ,
    )

    expect(said.question?.options[0]).toMatchObject({
      detail: 'Office Manager',
      changes: { contactId: JO.id, who: null },
    })
    expect(said.question?.options[0]?.changes).not.toHaveProperty('companyId')
  })

  it('asks which company, and never looks a person up at the one before it', () => {
    const said = heard(
      spoken(
        { who: 'Jo', day: '2026-12-10' },
        {
          company: {
            found: null,
            from_page: false,
            heard: 'Sample',
            choices: [
              {
                key: LOGISTICS.id,
                name: LOGISTICS.name,
                detail: null,
                city: 'Perth',
                industry: 'Freight',
                source: 'hubspot',
              },
              {
                key: 'lead:12',
                name: 'Sample Labs',
                detail: null,
                city: 'Perth',
                industry: 'Science',
                source: 'lead',
              },
            ],
          },
          person: { found: null, choices: [], heard: 'Jo' },
          unsure: 'Which Sample?',
        },
      ),
      BY_HAND,
      NOT_READ,
    )

    expect(said.changes).toEqual({
      companyId: null,
      companyName: null,
      contactId: null,
      who: 'Jo',
      startsAt: null,
      day: '2026-12-10',
      time: '11:00',
    })
    // A lead isn't in HubSpot yet, so a meeting can't be linked to it.
    expect(said.question).toEqual({
      about: 'company',
      words: 'Which Sample?',
      options: [
        {
          id: LOGISTICS.id,
          name: LOGISTICS.name,
          detail: 'Freight · Perth',
          changes: { companyId: LOGISTICS.id, companyName: LOGISTICS.name, contactId: null },
        },
      ],
    })
    expect(filledWords(said)).toBe('Filled in when. Pick the company.')
  })

  it("has its own question when the server's has no words", () => {
    const said = heard(spoken({ who: 'Jo' }, { person: whichPerson('Jo', []) }), BY_HAND, NOT_READ)

    expect(said.question).toEqual({ about: 'person', words: 'Which Jo?', options: [] })
    expect(filledWords(said)).toBe('Pick who you mean.')
  })

  it('never offers to add a company, as the server does where that can be done', () => {
    const nowhere = { found: null, from_page: false, heard: 'Sampel', choices: [] }
    const unsure = "Sampel isn't in HubSpot. Add it, or pick another company."
    const question = (company: AssistantCommand['company'], words: string) =>
      heard(spoken({}, { company, unsure: words }), BY_HAND, NOT_READ).question

    expect(question(nowhere, unsure)).toEqual({
      about: 'company',
      words: "We couldn't find 'Sampel' in HubSpot. Pick the company, or leave it out.",
      options: [],
    })
    // A lead is found, and the server says what to do about it.
    const lead = atCompany({ id: 'lead:12', name: 'Sample Labs' })
    const first = "Sample Labs isn't in HubSpot yet, so there is nobody to invite. Add it first."
    expect(question(lead, first)?.words).toBe(first)
  })
})

describe('when', () => {
  const day = spoken({ day: '2026-12-10' })
  const time = spoken({ time: '15:00' })
  const picked = { ...EMPTY, startsAt: inMelbourne('2026-12-09', '10:30') }

  it('keeps the other half of a free time that was picked', () => {
    expect(heard(day, picked, NOT_READ).changes).toEqual({
      startsAt: null,
      day: '2026-12-10',
      time: '10:30',
    })
    expect(heard(time, picked, NOT_READ).changes).toEqual({
      startsAt: null,
      day: '2026-12-09',
      time: '15:00',
    })
  })

  it('keeps the other half of words that the server read', () => {
    const words = { ...EMPTY, day: 'Wednesday', time: 'at 10' }
    const read = { startsAt: inMelbourne('2026-12-09', '10:00'), zone: MELBOURNE }

    expect(newWhen('2026-12-10', null, words, read)).toEqual({
      startsAt: null,
      day: '2026-12-10',
      time: '10:00',
    })
    // Not read yet: the words stay, and the server reads them.
    expect(newWhen('2026-12-10', null, words, { startsAt: null, zone: null })).toEqual({
      startsAt: null,
      day: '2026-12-10',
      time: 'at 10',
    })
  })

  it('leaves the other half empty when the form has none', () => {
    expect(heard(day, EMPTY, NOT_READ).changes).toEqual({
      startsAt: null,
      day: '2026-12-10',
      time: null,
    })
  })
})

describe('where', () => {
  const onZoom: BookingFields = {
    ...BY_HAND,
    placeKind: 'online',
    place: null,
    onlineWith: 'zoom',
    links: { zoom: ZOOM_LINK },
  }

  it('keeps the platform of a meeting that is online already', () => {
    expect(heard(spoken({ place_kind: 'online' }), onZoom, NOT_READ).changes).toEqual({})
  })

  it.each(['their_office', null] as const)(
    'keeps the address that was typed for their office (picked: %s)',
    (placeKind) => {
      const typed = { ...BY_HAND, placeKind, place: '12 Sample Street, level 3' }
      const said = heard(spoken({ place_kind: 'their_office' }), typed, NOT_READ)
      expect({ ...typed, ...said.changes }).toEqual({ ...typed, placeKind: 'their_office' })
      expect(said.filled).toEqual(['where'])

      const other = spoken({ place_kind: 'their_office', place: '1 Sample Road' })
      expect(heard(other, typed, NOT_READ).changes).toMatchObject({ place: '1 Sample Road' })
    },
  )

  it('lets go of it when their office is another company’s', () => {
    const typed = { ...BY_HAND, placeKind: 'their_office', place: '12 Sample Street' } as const
    const said = heard(
      spoken(
        { company_id: LOGISTICS.id, place_kind: 'their_office' },
        { company: atCompany(LOGISTICS) },
      ),
      typed,
      NOT_READ,
    )
    expect(said.changes).toMatchObject({
      companyId: LOGISTICS.id,
      placeKind: 'their_office',
      place: null,
    })
  })

  it('has no platform yet when an office meeting goes online', () => {
    const said = heard(spoken({ place_kind: 'online' }), BY_HAND, NOT_READ)

    expect(said.changes).toEqual({ placeKind: 'online', place: null, onlineWith: null })
    expect(said.needsLink).toBeNull()
  })

  it('has nothing to paste when the link is there', () => {
    const again = spoken({ place_kind: 'online', online_with: 'zoom' })

    expect(heard(again, onZoom, NOT_READ).needsLink).toBeNull()
    expect(heard(again, { ...onZoom, links: {} }, NOT_READ).needsLink).toBe('zoom')
  })

  it('keeps the links that were pasted, for a look back', () => {
    const office = heard(spoken({ place_kind: 'our_office' }), onZoom, NOT_READ)

    expect({ ...onZoom, ...office.changes }.links).toEqual({ zoom: ZOOM_LINK })
  })
})

describe("what it's about", () => {
  const rest = spoken({ unplaced: 'Bring the samples' })

  it('turns "Add it to the invite" off for new words: nobody has read them yet', () => {
    const budget = spoken({ about: 'The budget' })
    expect(heard(budget, BY_HAND, NOT_READ)).toMatchObject({
      changes: { about: 'The budget', aboutInInvite: false },
      unshared: true,
    })
    // The same words again change nothing.
    const again = heard(budget, { ...BY_HAND, about: 'The budget' }, NOT_READ)
    expect({ ...again.changes, unshared: again.unshared }).toEqual({
      about: 'The budget',
      unshared: false,
    })
  })

  it('turns it off as words are added to it', () => {
    expect(heard(rest, BY_HAND, NOT_READ)).toMatchObject({
      changes: { aboutInInvite: false },
      unshared: true,
    })
    // It was off: nothing to say about it.
    expect(heard(rest, { ...BY_HAND, aboutInInvite: false }, NOT_READ).unshared).toBe(false)
  })

  it.each([
    ['nothing there', null, null, 'B', 'B'],
    ['words for it', 'A', 'New', null, 'New'],
    ['the rest, under them', 'A', null, 'B', 'A\nB'],
    ['both', 'A', 'New', 'B', 'New\nB'],
    ['only spaces', '  ', null, ' B ', 'B'],
    ['nothing at all', null, null, null, null],
  ])('joins what was there and what was said: %s', (_, now, about, unplaced, joined) => {
    expect(aboutWith(now, about, unplaced)).toEqual({ about: joined, cut: false })
  })

  it('says so when it is full', () => {
    const full = { ...BY_HAND, about: 'x'.repeat(ABOUT_MAX - 4) }
    const said = heard(rest, full, NOT_READ)

    expect(said.changes.about).toHaveLength(ABOUT_MAX)
    expect(filledWords(said)).toBe(
      "Your words are in “What it's about”. It is full, so the end was left out. " +
        '“Add it to the invite” is off now. Check it before you book.',
    )
  })

  it('says nothing of it when a full one was left as it is', () => {
    const full = { ...BY_HAND, about: 'x'.repeat(ABOUT_MAX + 20) }

    expect(heard(spoken({ minutes: 30 }), full, NOT_READ)).toMatchObject({
      changes: { minutes: 30 },
      cut: false,
    })
  })
})

it('says what the voice bar says while the words are read', () => {
  expect(WORKING).toBe(BAR_IS_WORKING)
})

describe('when nothing is filled in', () => {
  it('has no reason of its own for words it could not make out', () => {
    const answer = {
      ...spoken({}),
      booking: null,
      // For a command, where the words say what to do. On this form they never do.
      unsure: 'Not clear: “um, 12”. Say what to do and for which company.',
    }

    expect(hear({ ...answer, action: 'unclear' }, BY_HAND, NOT_READ)).toEqual({ why: null })
    expect(hear(answer, BY_HAND, NOT_READ)).toEqual({ why: answer.unsure })
  })

  it.each(['not_connected', 'reconnect', 'off', 'no_access', 'failed'] as const)(
    "gives the server's reason when Outlook is %s",
    (state) => {
      const answer = spoken(
        { state, day: '2026-12-10' },
        { read_back: 'Connect your Outlook calendar in Calendar first.' },
      )

      expect(hear(answer, BY_HAND, NOT_READ)).toEqual({ why: answer.read_back })
    },
  )

  it('knows when there was nothing in it for the form', () => {
    expect(heard(spoken({}), BY_HAND, NOT_READ)).toMatchObject({ changes: {}, empty: true })
    expect(heard(spoken({}, { unsure: ONLY_FILLS }), BY_HAND, NOT_READ)).toMatchObject({
      changes: {},
      empty: false,
      note: ONLY_FILLS,
    })
  })

  it('leaves everybody who is picked', () => {
    for (const person of [SAM, JO, PRIYA]) {
      const now = { ...BY_HAND, contactId: person.id }
      expect({ ...now, ...heard(spoken({ minutes: 30 }), now, NOT_READ).changes }).toEqual({
        ...now,
        minutes: 30,
      })
    }
  })
})
