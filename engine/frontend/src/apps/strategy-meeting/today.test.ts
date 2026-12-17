/**
 * The Strategy meeting's items on Today (PLAN-V38 T1-5, choice 21), as the backend sends them
 * (`apps/strategy_meeting/today.py`), with no screen: each goes to its own page of the tab, with
 * that page's icon, and says the backend's words. The reminder the day before, the meeting on the
 * day, the minutes to send (the Run tick's) and my late actions. Made-up days only.
 */
import { matchRoutes } from 'react-router'
import { describe, expect, it } from 'vitest'
import type { TodayItem } from '@/api/types'
import { itemIcon, lineOf } from '@/apps/assistant/needs-you-lines'
import { nextUpSays } from '@/apps/assistant/today/context'
import { item, TEST_DAY, TEST_NOW } from '@/apps/assistant/today/fixtures'
import { itemHref, itemsAsNextUp } from '@/apps/assistant/today/rows'
import { routes } from '@/router'
import { TAB_ICONS } from './names'

function strategyItem(change: Partial<TodayItem>): TodayItem {
  return item({ app: 'strategy_meeting', place: 'next_up', count: null, button: null, ...change })
}

const REMINDER = strategyItem({
  id: 'strategy_meeting:update_reminder:2026-11-20',
  kind: 'strategy_updates',
  title: "Update your key projects for tomorrow's strategy meeting",
  line: "1 of your projects isn't ready yet.",
  link: '/strategy-meeting/updates',
  weight: 80,
  count: 1,
  button: 'Update now',
})
const MEETING = strategyItem({
  id: 'strategy_meeting:meeting:2026-11-19',
  kind: 'strategy_meeting',
  title: 'Strategy meeting today, 9:00 am',
  line: '12 of 18 projects ready.',
  link: '/strategy-meeting',
  weight: 90,
  button: 'Start meeting',
})
const MINUTES = strategyItem({
  id: 'strategy_meeting:minutes:5d1c',
  kind: 'strategy_minutes',
  title: 'Minutes ready to send',
  line: 'From the meeting on Tue 17 Nov.',
  link: '/strategy-meeting/minutes',
  weight: 70,
  button: 'Send',
})
const LATE = strategyItem({
  id: 'strategy_meeting:late_actions',
  kind: 'strategy_late_actions',
  title: '3 late actions',
  line: 'The oldest was due Mon 16 Nov.',
  link: '/strategy-meeting/actions',
  weight: 60,
  count: 3,
})

describe("the Strategy meeting's items on Today", () => {
  it.each([
    { one: REMINDER, to: '/strategy-meeting/updates', icon: TAB_ICONS.statusUpdates },
    { one: MEETING, to: '/strategy-meeting', icon: TAB_ICONS.tab },
    { one: MINUTES, to: '/strategy-meeting/minutes', icon: TAB_ICONS.minutes },
    { one: LATE, to: '/strategy-meeting/actions', icon: TAB_ICONS.actions },
  ])('opens $one.kind on $to, with its icon', ({ one, to, icon }) => {
    expect(itemHref(one)).toBe(to)
    // A page of this app: one of the tab's routes.
    const matched = matchRoutes(routes, to)?.at(-1)?.route
    expect(matched?.path, to).not.toBe('*')
    expect(matched?.lazy ?? matched?.Component ?? matched?.element, to).toBeDefined()
    expect(itemIcon(one)).toBe(icon)
    const [row] = itemsAsNextUp([one])
    if (!row) throw new Error('no row')
    expect(lineOf(row.row, TEST_DAY, false, TEST_NOW)).toMatchObject({ to, icon })
  })

  it("says the backend's words, and never a number twice", () => {
    const says = (one: TodayItem): string => {
      const [row] = itemsAsNextUp([one])
      if (!row) throw new Error('no row')
      return nextUpSays(row, TEST_DAY, TEST_NOW).title
    }
    expect(says(REMINDER)).toBe("Update your key projects for tomorrow's strategy meeting")
    expect(says(MEETING)).toBe('Strategy meeting today, 9:00 am')
    expect(says(MINUTES)).toBe('Minutes ready to send')
    expect(says(LATE)).toBe('3 late actions')
  })
})
