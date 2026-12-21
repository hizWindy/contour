/**
 * The one button a "Talk about these first" card gets (PLAN-V40 choice 45), chosen by its first
 * reason, and what a card's small form sends. Plain code with no screen, so its rules are tested
 * on their own.
 *
 * | The card's first reason | Its button | What it does |
 * |---|---|---|
 * | A date that passed | Set a new date | A small form on the card, with one date |
 * | Weeks with no activity | Prep a call | Opens the company's call prep |
 * | A late action | Open the action | Opens Actions on Everyone, searched for the project |
 * | No next action | Add a next action | A small form on the card: what, by when and who |
 * | A date that moved twice, or put first by hand | None | It needs talking about, not a click |
 *
 * - **Only someone who may change the project** gets a button: the row's `can_change` (the Run
 *   tick, or its rep), and never a Viewer. Everyone else sees the card as it was.
 * - **Prep a call** also needs the company's key and both Companies ticks, as a next step does.
 */
import type { StrategyCard, StrategyProject, StrategyRep } from '@/api/hooks/strategy-projects'
import type {
  StrategyCardField,
  StrategyPerson,
  StrategyUpdateEdit,
} from '@/api/hooks/strategy-updates'
import { prepHref, type NextStepAccess } from '@/components/next-step'
import { actionsHref } from '../actions/params'
import { CONTRACT_BY, STRATEGY_BY } from './panel-words'

/** The deal's date a card can set: the one its row shows. */
export type CardDateField = 'strategy_on' | 'close_on'

export type CardFix =
  | { kind: 'date'; field: CardDateField; label: string }
  | { kind: 'next_action' }
  | { kind: 'prep'; href: string }
  | { kind: 'action'; href: string }

/** What a card's form saves: one date, or the next action. */
export type CardChange =
  | { kind: 'date'; field: CardDateField; label: string; on: string }
  | { kind: 'next_action'; what: string; dueOn: string | null; ownerId: string | null }

/** The name a card goes by: its company, else its deal. */
export function cardName(card: Pick<StrategyCard, 'company_name' | 'deal_name'>): string {
  return card.company_name ?? card.deal_name
}

/**
 * A card's one button, or null: by its first reason, for someone who may change its project.
 * `project` is the card's row on the list, and `viewer` a person who only reads.
 */
export function fixOf(
  card: StrategyCard,
  project: StrategyProject | null | undefined,
  access: Pick<NextStepAccess, 'companies' | 'callPrep'>,
  viewer = false,
): CardFix | null {
  if (!project?.can_change || viewer) return null
  switch (card.reasons[0]?.kind) {
    case 'date_passed':
      return project.date_kind === 'close'
        ? { kind: 'date', field: 'close_on', label: CONTRACT_BY }
        : { kind: 'date', field: 'strategy_on', label: STRATEGY_BY }
    case 'quiet':
      // Call prep is a HubSpot company's, for someone with the Companies ticks.
      return card.company_key && access.companies && access.callPrep
        ? { kind: 'prep', href: prepHref(card.company_key) }
        : null
    case 'late_action':
      return { kind: 'action', href: actionsHref(cardName(card)) }
    case 'no_next_action':
      return { kind: 'next_action' }
    default:
      // A date that moved twice, or a card put first by hand: it needs talking about.
      return null
  }
}

/** The field the check and the save name, so nothing else on the update goes with it. */
export function onlyOf(change: CardChange): StrategyCardField {
  if (change.kind === 'next_action') return 'next_action'
  return change.field === 'close_on' ? 'close_date' : 'strategy_on'
}

/** The change as the update takes it, before the check. */
export function editOf(change: CardChange): Omit<StrategyUpdateEdit, 'version'> {
  if (change.kind === 'next_action') {
    return {
      next_action: { what: change.what.trim(), due_on: change.dueOn, owner_id: change.ownerId },
    }
  }
  return { fields: { [change.field]: change.on } }
}

/** Taking that change off the update again: Undo, or a save that was refused. */
export function backOf(change: CardChange): Omit<StrategyUpdateEdit, 'version'> {
  if (change.kind === 'next_action') return { next_action: null }
  return { undo_fields: [change.field === 'close_on' ? 'close_date' : 'strategy_on'] }
}

/** The project's rep, as its group's list names them: who a new next action starts with. */
export function repToStart(project: StrategyProject | null | undefined): StrategyRep | null {
  if (!project) return null
  return (project.group === 'cr' ? project.cr_rep : project.bd_rep) ?? null
}

/**
 * Who a next action can go to: everyone who owns a key project, by name, with the signed-in person
 * and the project's own rep always there. A rep with no Contour HQ account can't be picked.
 */
export function peopleOf(
  projects: readonly StrategyProject[],
  always: readonly (StrategyRep | StrategyPerson | null | undefined)[] = [],
): StrategyPerson[] {
  const people = new Map<string, string>()
  const add = (id: string | null | undefined, name: string | undefined): void => {
    if (id && name && !people.has(id)) people.set(id, name)
  }
  for (const one of always) {
    if (!one) continue
    add('account_id' in one ? one.account_id : one.id, one.name)
  }
  for (const project of projects) {
    add(project.bd_rep?.account_id, project.bd_rep?.name)
    add(project.cr_rep?.account_id, project.cr_rep?.name)
  }
  return [...people]
    .map(([id, name]) => ({ id, name }))
    .sort((one, other) => one.name.localeCompare(other.name))
}
