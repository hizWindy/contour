/**
 * Status updates' words (PLAN-V38 T3-3): the save's words stay true to where each update goes,
 * and each rule that picks between words, case by case. Made-up names only.
 */
import { describe, expect, it } from 'vitest'
import {
  contoso,
  DAY_BEFORE,
  MEETING_AT,
  MEETING_DAY,
  northwind,
  NORTHWIND_NOW,
  places,
} from './fixtures'
import {
  allUpToDate,
  changesWords,
  dealPlacesLine,
  editFootLine,
  fillHelp,
  holdWords,
  meetingWhen,
  mineTabCount,
  nextActionWords,
  notStartedLine,
  notStartedPeople,
  nowHead,
  projectsReady,
  readyFor,
  saveLabel,
  saveLine,
  saveOneLabel,
  savedLine,
  stateWords,
  sumOf,
  upToDateWhy,
} from './words'

const KEPT = contoso({ choice: 'keep_old', goes_to_hubspot: false })
const IN_CONTOUR = northwind({ goes_to_hubspot: false, fields: [] })

describe('the save bar', () => {
  it('says "to HubSpot" only when every update it saves goes there', () => {
    expect(saveLabel(sumOf([northwind(), contoso()]))).toBe('Save 2 updates to HubSpot')
    expect(saveLabel(sumOf([northwind()]))).toBe('Save 1 update to HubSpot')
    expect(saveLabel(sumOf([northwind(), KEPT]))).toBe('Save 1 update to HubSpot')
    expect(saveLabel(sumOf([IN_CONTOUR, contoso()]))).toBe('Save 2 updates')
    expect(saveLabel(sumOf([IN_CONTOUR]))).toBe('Save 1 update')
    expect(saveLabel(sumOf([KEPT]))).toBe('Confirm and finish')
  })

  it('says what was saved, and where', () => {
    const at = '2026-12-21T05:12:00Z'
    expect(savedLine(at, sumOf([northwind()]))).toBe('Saved to HubSpot at 4:12 pm')
    expect(savedLine(at, sumOf([IN_CONTOUR]))).toBe('Saved in Contour HQ at 4:12 pm')
    expect(savedLine(at, sumOf([IN_CONTOUR, northwind()]))).toBe('Saved at 4:12 pm')
    expect(savedLine(at, sumOf([KEPT]))).toBe('Confirmed at 4:12 pm')
    // A kept update's fill still goes to HubSpot (T3-5), so it isn't all in Contour HQ.
    const keptFill = northwind({ choice: 'keep_old', goes_to_hubspot: true })
    expect(savedLine(at, sumOf([IN_CONTOUR, keptFill]))).toBe('Saved at 4:12 pm')
    expect(savedLine(at, sumOf([IN_CONTOUR, KEPT]))).toBe('Saved in Contour HQ at 4:12 pm')
    expect(saveLabel(sumOf([IN_CONTOUR, keptFill]))).toBe('Save 1 update')
  })

  it('counts the 5 seconds in words, and says nothing has gone', () => {
    expect(holdWords(sumOf([northwind()]))(5)).toBe(
      'Saving to HubSpot in 5 s. Nothing has been sent yet.',
    )
    expect(holdWords(sumOf([IN_CONTOUR]))(3)).toBe('Saving in 3 s. Nothing has been saved yet.')
    expect(holdWords(sumOf([KEPT]))(1)).toBe('Confirming in 1 s. Nothing has been saved yet.')
  })

  it("gives a phone's draft its own button", () => {
    expect(saveOneLabel(northwind())).toBe('Save to HubSpot')
    expect(saveOneLabel(IN_CONTOUR)).toBe('Save')
    expect(saveOneLabel(KEPT)).toBe('Confirm the old update')
    expect(saveOneLabel(northwind({ state: 'not_saved' }))).toBe('Try again')
  })
})

describe('the line under the drafts', () => {
  it('says how many go to HubSpot, what else changes and what is kept', () => {
    expect(saveLine([northwind(), contoso()], places())).toBe(
      '2 updates will go to HubSpot. It also fills 1 empty field.',
    )
    expect(saveLine([northwind({ fields: [] }), KEPT], places())).toBe(
      "1 update will go to HubSpot. You're keeping the old update.",
    )
    expect(saveLine([contoso()], places('contour'))).toBe('1 update will be saved in Contour HQ.')
    expect(saveLine([KEPT, contoso({ choice: 'keep_old' })], places())).toBe(
      "You're keeping both old updates. Saving confirms they are still right.",
    )
    expect(saveLine([], places())).toBeNull()
  })

  it("counts a kept update's fills and other changes, which are still saved", () => {
    const keptWithFill = northwind({ choice: 'keep_old', will_save: NORTHWIND_NOW })
    expect(saveLine([keptWithFill], places())).toBe(
      "You're keeping the old update. Saving confirms it is still right. It also fills 1 empty field.",
    )
    expect(saveLine([keptWithFill, contoso()], places())).toBe(
      "1 update will go to HubSpot. It also fills 1 empty field. You're keeping the old update.",
    )
    const [fill] = keptWithFill.fields
    const rating = { ...fill, field: 'rating' as const, label: 'Rating', source: 'rep' as const }
    expect(
      saveLine([{ ...keptWithFill, fields: [{ ...fill, fill: false }, rating] }], places()),
    ).toBe(
      "You're keeping the old update. Saving confirms it is still right. It also changes 1 other field.",
    )
  })
})

describe('a card', () => {
  it('says its state in words', () => {
    expect(stateWords(northwind())).toBe('Will be saved')
    expect(stateWords(northwind({ choice: 'own', own_text: 'Mine.' }))).toBe(
      'Edited, will be saved',
    )
    expect(stateWords(KEPT)).toBe('Keeping the old update')
    expect(stateWords(northwind({ state: 'not_saved' }))).toBe('Not saved')
    expect(stateWords(northwind({ state: 'saved' }))).toBe('Saved')
  })

  it('never says "In HubSpot" for a status kept in Contour HQ', () => {
    expect(nowHead(northwind(), DAY_BEFORE)).toBe('In HubSpot now, updated 10 Dec')
    expect(nowHead(northwind({ now: { ...northwind().now, where: 'contour' } }), DAY_BEFORE)).toBe(
      'In Contour HQ now, updated 10 Dec',
    )
    expect(nowHead(northwind({ now: { ...northwind().now, saved_at: null } }), DAY_BEFORE)).toBe(
      'In HubSpot now',
    )
  })

  it("names the next action: the person's own, AI's, or the one there now", () => {
    expect(nextActionWords(northwind(), DAY_BEFORE)).toBe(
      'Send the Level 12 test fit · Wed 23 Dec · Sam',
    )
    expect(nextActionWords(contoso(), DAY_BEFORE)).toBe('Follow up their legal team')
  })

  it('names the next action there now on a kept update, which keeps it too', () => {
    const there = 'Call their CFO · Fri 8 Jan 2027 · Sam'
    expect(nextActionWords(northwind({ choice: 'keep_old' }), DAY_BEFORE)).toBe(there)
    const own = { what: 'Book the site visit', due_on: '2026-12-24', owner: null }
    expect(
      nextActionWords(
        northwind({ choice: 'keep_old', next_action: own, no_next_action: true }),
        DAY_BEFORE,
      ),
    ).toBe(there)
    // One too long to keep here has its words only.
    const long = { ...northwind().now, action: null }
    expect(nextActionWords(northwind({ choice: 'keep_old', now: long }), DAY_BEFORE)).toBe(
      'Call their CFO',
    )
    const none = { ...northwind().now, next_action: null, action: null }
    expect(nextActionWords(northwind({ choice: 'keep_old', now: none }), DAY_BEFORE)).toBe(
      'No next action',
    )
  })

  it('says "No next action" when the person picked it, never the draft\'s', () => {
    expect(nextActionWords(northwind({ no_next_action: true }), DAY_BEFORE)).toBe('No next action')
    expect(nextActionWords(northwind({ choice: 'own', no_next_action: true }), DAY_BEFORE)).toBe(
      'No next action',
    )
  })

  it("lists the person's own changes", () => {
    const rating = { ...northwind().fields[0], field: 'rating' as const, label: 'Rating' }
    expect(
      changesWords([{ ...rating, source: 'rep', value_on: null, value_int: 4 }], DAY_BEFORE),
    ).toBe('Also changes: Rating to 4 of 5.')
    expect(changesWords(northwind().fields, DAY_BEFORE)).toBeNull()
  })
})

describe('the tiles and the end', () => {
  it('says when the meeting is, from the page’s day', () => {
    expect(meetingWhen(MEETING_DAY, MEETING_AT, DAY_BEFORE)).toBe('tomorrow, Tue 22 Dec, 9:00 am')
    expect(meetingWhen(MEETING_DAY, MEETING_AT, MEETING_DAY)).toBe('today, 9:00 am')
    expect(meetingWhen(MEETING_DAY, MEETING_AT, '2026-12-18')).toBe('on Tue 22 Dec, 9:00 am')
    expect(readyFor(MEETING_DAY, DAY_BEFORE)).toBe("You're ready for tomorrow.")
    expect(readyFor(MEETING_DAY, MEETING_DAY)).toBe("You're ready for today's meeting.")
  })

  it('counts who is ready, and who has not started', () => {
    expect(projectsReady(16, 18)).toBe('16 of 18 projects ready')
    expect(projectsReady(0, 0)).toBe('No key projects yet')
    expect(notStartedLine(4, 4)).toBe(
      '0 of 4 ready. AI has drafted all 4, so it takes about 2 minutes.',
    )
    expect(notStartedLine(4, 3)).toBe(
      '0 of 4 ready. AI has drafted 3 of 4, so it takes about 2 minutes.',
    )
    expect(notStartedLine(1, 1)).toBe(
      '0 of 1 ready. AI has drafted it, so it takes about a minute.',
    )
    expect(notStartedLine(4, 0)).toBe('0 of 4 ready.')
    expect(notStartedPeople(['Jo Sample', 'Pat Sample'], 7)).toBe(
      'Jo Sample and Pat Sample: 0 of 7 ready.',
    )
  })

  it('says why one of mine is up to date', () => {
    expect(upToDateWhy('nothing_new', '2026-12-10T23:00:00Z', DAY_BEFORE)).toBe(
      'Nothing new since your update on 11 Dec',
    )
    expect(upToDateWhy('updated', '2026-12-20T21:40:00Z', DAY_BEFORE)).toBe('Saved today, 8:40 am')
    expect(upToDateWhy('updated', '2026-12-09T23:00:00Z', DAY_BEFORE)).toBe('Saved 10 Dec')
  })

  it('counts the tab, and the end says what was kept', () => {
    expect(mineTabCount(2, 4)).toBe('2 to check')
    expect(mineTabCount(0, 4)).toBe('All 4 ready')
    expect(mineTabCount(0, 0)).toBeNull()
    expect(allUpToDate(4, 1)).toBe(
      'All 4 of your key projects are up to date. You kept 1 old update.',
    )
    expect(allUpToDate(1, 0)).toBe('Your key project is up to date.')
  })
})

describe('Edit', () => {
  it('says nothing leaves yet, and where the deal’s fields go', () => {
    expect(editFootLine(true, false)).toBe(
      'Nothing goes to HubSpot yet. Your changes go with the others when you save.',
    )
    expect(editFootLine(false, true)).toBe(
      'Nothing is saved yet. Your changes go with this update when you save it.',
    )
    expect(dealPlacesLine(places())).toBe(
      'Contract by goes to HubSpot. Strategy by, Rating and the place on the list stay in Contour HQ.',
    )
  })

  it("says what happens to AI's fill of an empty date, as the card does", () => {
    const [fill] = northwind().fields
    expect(fillHelp(fill, DAY_BEFORE)).toBe(
      'AI fills it with Wed 30 Jun 2027 when you save. A date here replaces it.',
    )
    expect(fillHelp({ ...fill, fill: false }, DAY_BEFORE)).toBe(
      'AI suggested Wed 30 Jun 2027. It stays empty unless you set a date.',
    )
  })
})
