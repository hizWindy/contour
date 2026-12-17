/**
 * The order of the projects in Ctrl+K while something is typed (`command-order.ts`, PLAN-V22
 * T2-1): the project whose page matches best comes first, because the menu never sorts the
 * projects itself and Enter takes the first entry that matches at all.
 */
import { describe, expect, it } from 'vitest'
import type { SignIn } from '@/api/hooks/auth'
import { MODULES } from '@/modules'
import { byBestMatch } from './command-order'

const OFF: SignIn = { state: 'off' }

/**
 * The projects in menu order: Reporting first, right after Home (PLAN-V31 choice 24), then
 * PLAN-V29's, with the Strategy meeting right after the Assistant (PLAN-V38 choice 1), then
 * Calendar (PLAN-V35 T6-9, choice 5), then Ops and Finance, last. Home and Admin aren't projects.
 */
const MENU = [
  'Reporting',
  'Companies',
  'Research',
  'Deals',
  'Assistant',
  'Strategy meeting',
  'Calendar',
  'Lead Finder',
  'Ops',
  'Finance',
]

const names = (search: string, signIn: SignIn = OFF): string[] =>
  byBestMatch(MODULES, signIn, search).map((module) => module.name)

describe("Ctrl+K's projects, while something is typed", () => {
  it('keep the menu order while nothing is typed', () => {
    expect(names('')).toEqual(MENU)
    expect(names('   ')).toEqual(MENU)
  })

  it('put the project with the best page first', () => {
    // Results has "csv" among its words; Call logs only brushes past the letters.
    expect(names('csv')[0]).toBe('Lead Finder')
    expect(names('call logs')[0]).toBe('Assistant')
    expect(names('activity')[0]).toBe('Assistant')
    expect(names('prep')[0]).toBe('Companies')
    expect(names('pipeline')[0]).toBe('Deals')
  })

  it('keep the menu order for a tie', () => {
    // Nothing matches anywhere: every project scores 0.
    expect(names('zzzz')).toEqual(MENU)
  })

  it('find Reporting by its words, its old name too, and never by the words other pages are found by', () => {
    // Reporting is the first project, so a word that only brushed past its letters would open it
    // instead of the page asked for (Enter takes the first entry that matches). It was Dashboards
    // until PLAN-V31 (choice 22): someone who still types that finds it (choice 23).
    const words = ['reporting', 'report', 'dashboard', 'dashboards', 'dash', 'kpi', 'targets', 'bd']
    for (const word of [...words, 'funnel', 'first meetings']) {
      expect(names(word)[0], word).toBe('Reporting')
    }
    const theirs: [string, string][] = [
      ['csv', 'Lead Finder'],
      ['call logs', 'Assistant'],
      ['activity', 'Assistant'],
      ['prep', 'Companies'],
      ['pipeline', 'Deals'],
      ['meetings', 'Assistant'],
      ['results', 'Lead Finder'],
      ['research', 'Research'],
      ['deals', 'Deals'],
      // The weekly report's page (PLAN-V35 T5-2): its name ends in "report", Reporting's word.
      ['weekly report', 'Assistant'],
      // Finance is last, and found by its own words only (PLAN-V35 T2-3).
      ['claims', 'Finance'],
      ['expenses', 'Finance'],
      ['pay run', 'Finance'],
    ]
    for (const [word, project] of theirs) {
      expect(names(word)[0], word).toBe(project)
    }
  })

  it('find Calendar by its words, and never by the words other pages are found by', () => {
    // PLAN-V35 T6-9. Calendar comes before the Lead Finder, so a word that only brushed past its
    // letters would open it instead of the page asked for.
    for (const word of ['calendar', 'open calendar', 'outlook', 'connect outlook', 'diary']) {
      expect(names(word)[0], word).toBe('Calendar')
    }
    const theirs: [string, string][] = [
      ['meetings', 'Assistant'],
      ['today', 'Assistant'],
      ['tasks', 'Assistant'],
      ['call logs', 'Assistant'],
      ['results', 'Lead Finder'],
      ['csv', 'Lead Finder'],
      ['prep', 'Companies'],
      ['research', 'Research'],
      ['deals', 'Deals'],
      ['report', 'Reporting'],
    ]
    for (const [word, project] of theirs) {
      expect(names(word)[0], word).toBe(project)
    }
  })

  it('find the Strategy meeting by its words, and never by the words other pages are found by', () => {
    // PLAN-V38 choice 1. It comes right after the Assistant, before Calendar and the Lead Finder,
    // so a word that only brushed past its letters would open it instead of the page asked for.
    const words = [
      'strategy meeting',
      'strategy',
      'key projects',
      'status update',
      'my updates',
      'agreed actions',
      'late actions',
      'minutes',
    ]
    for (const word of words) {
      expect(names(word)[0], word).toBe('Strategy meeting')
    }
    const theirs: [string, string][] = [
      ['meetings', 'Assistant'],
      ['today', 'Assistant'],
      ['tasks', 'Assistant'],
      ['call logs', 'Assistant'],
      ['calendar', 'Calendar'],
      ['results', 'Lead Finder'],
      ['csv', 'Lead Finder'],
      ['prep', 'Companies'],
      ['research', 'Research'],
      ['deals', 'Deals'],
      ['pipeline', 'Deals'],
      ['report', 'Reporting'],
      ['claims', 'Finance'],
    ]
    for (const [word, project] of theirs) {
      expect(names(word)[0], word).toBe(project)
    }
  })

  it('count only the pages this person may see', () => {
    const meetingsOnly: SignIn = {
      state: 'signed_in',
      user: {
        id: '11111111-2222-3333-4444-555555555555',
        name: 'Jo Sample',
        position: null,
        email: 'jo@example.test',
        username: 'jo',
        role: 'staff',
        apps: ['companies'],
        features: ['companies.meetings'],
      },
    }
    // "activity" is Call logs' word, and Call logs isn't theirs: Meetings scores nothing for it.
    const order = byBestMatch(MODULES, meetingsOnly, 'activity')
    expect(order.map((module) => module.name)).toEqual(MENU)
  })
})
