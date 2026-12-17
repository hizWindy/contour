/**
 * Part 6's helpers on Key projects, made up for the tests and the browser check
 * (`scripts/strategy-projects.js`): the monthly check of Mon 7 Dec 2026 (its tile, and "Keep the
 * list right" with 2 to add and 1 to drop) and the realistic total after 14 meetings. They fit
 * the list in `fixtures.ts`: the drop and the projects at risk are on it, the adds aren't, and the
 * range sits under this quarter's A$15.6M. Made-up companies only. Only tests and the browser
 * check load it.
 */
import type {
  StrategyListCheck,
  StrategyListCheckTile,
  StrategyListSuggestion,
  StrategyListVerdict,
  StrategyRealisticTotal,
} from '@/api/hooks/strategy-check'
import { projectId } from './fixtures'

/** The newest check: the first Monday of December. */
export const CHECKED_ON = '2026-12-07'

type RuleKey = StrategyListVerdict['rule']

const AI_RULES: readonly RuleKey[] = ['fit', 'connection', 'growth']
const ORDER: readonly RuleKey[] = ['value', 'fit', 'timing', 'connection', 'growth']

/** The fourth tile, as `GET /strategy-meeting/projects` gives it to the Run tick. */
export function listCheckTile(change: Partial<StrategyListCheckTile> = {}): StrategyListCheckTile {
  return {
    checked_on: CHECKED_ON,
    to_add: 2,
    to_drop: 1,
    words: '2 to add, 1 to drop',
    ai: true,
    ...change,
  }
}

/** A deal's five verdicts: each met, but those named, which aren't met, with why. */
function verdicts(missed: Partial<Record<RuleKey, string>> = {}): StrategyListVerdict[] {
  return ORDER.map((rule) => {
    const words = missed[rule]
    return {
      rule,
      verdict: words === undefined ? 'met' : 'not_met',
      words: words ?? null,
      by: AI_RULES.includes(rule) ? 'ai' : 'code',
    }
  })
}

/** One suggestion: an add of Fabrikam Freight, this quarter, meeting all 5 rules. */
export function suggestion(change: Partial<StrategyListSuggestion> = {}): StrategyListSuggestion {
  return {
    hubspot_deal_id: '9501',
    project_id: null,
    version: null,
    kind: 'add',
    deal_name: 'New head office for 300',
    company_name: 'Fabrikam Freight',
    location: 'Melbourne',
    amount_cents: 360_000_000,
    group: 'bd',
    section: 'bd_now',
    quarter: 'this',
    why: 'Their lease ends in 2027, and they hired 80 people this year.',
    ai_written: true,
    rules: verdicts(),
    met: 5,
    rules_words: 'Meets all 5 rules.',
    done: false,
    ...change,
  }
}

/** The newest check, as `GET /strategy-meeting/list-check` gives it. */
export function listCheck(change: Partial<StrategyListCheck> = {}): StrategyListCheck {
  return {
    checked_on: CHECKED_ON,
    ai: true,
    ai_note: null,
    rules: [
      { key: 'value', name: 'A$2M or more', by: 'code' },
      { key: 'fit', name: 'a Contour-style project we can win', by: 'ai' },
      { key: 'timing', name: 'good timing', by: 'code' },
      { key: 'connection', name: 'a good connection', by: 'ai' },
      { key: 'growth', name: 'a growing business', by: 'ai' },
    ],
    deals_checked: 212,
    to_add: 2,
    to_drop: 1,
    words: '2 to add, 1 to drop',
    suggestions: [
      suggestion(),
      suggestion({
        hubspot_deal_id: '9502',
        deal_name: 'Three floors at Barangaroo',
        company_name: 'Sample Health',
        location: 'Sydney',
        amount_cents: 240_000_000,
        section: 'bd_next',
        quarter: 'next',
        why: 'Its strategy date is in February, and the deal is worth A$2.4M.',
        ai_written: false,
        rules: verdicts({ connection: 'no good connection yet' }),
        met: 4,
        rules_words: 'Meets 4 of 5: no good connection yet.',
      }),
      suggestion({
        hubspot_deal_id: '9003',
        project_id: projectId(3),
        version: 4,
        kind: 'drop',
        deal_name: 'Refit of level 9',
        company_name: 'Acme Software',
        location: 'Sydney',
        amount_cents: 190_000_000,
        section: 'bd_now',
        quarter: 'this',
        why: 'Nothing can start until the landlord finishes the building works.',
        ai_written: true,
        rules: verdicts({ value: 'under A$2M', growth: 'no sign of growth yet' }),
        met: 3,
        rules_words: 'Meets 3 of 5: under A$2M and no sign of growth yet.',
      }),
    ],
    ...change,
  }
}

/** This quarter's likely range after 14 meetings, with AI's lines under "Why?". */
export function realisticTotal(
  change: Partial<StrategyRealisticTotal> = {},
): StrategyRealisticTotal {
  return {
    meetings: 14,
    meetings_needed: 12,
    low_cents: 1_320_000_000,
    high_cents: 1_490_000_000,
    why: [
      'Each project counts by its chance of staying in this quarter, learned from the 14 meetings since 15 Sep.',
      '5 of 40 dates slipped out of their quarter by the next meeting, and 1 meeting is left this quarter.',
      'Most at risk: Northwind Traders (date moved 2 times) and Sample Legal (quiet for 20 days).',
    ],
    ai_written: true,
    at_risk: [
      {
        project_id: projectId(1),
        company_name: 'Northwind Traders',
        deal_name: 'Head office over two levels',
        words: 'date moved 2 times',
      },
      {
        project_id: projectId(2),
        company_name: 'Sample Legal',
        deal_name: 'Move to 120 Collins St',
        words: 'quiet for 20 days',
      },
    ],
    ...change,
  }
}
