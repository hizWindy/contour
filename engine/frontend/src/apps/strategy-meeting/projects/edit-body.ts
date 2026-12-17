/**
 * What Edit sends, and which of a project's facts it changes here (PLAN-V38 T2-3, choice 8). Plain
 * data, no screen, so each rule is tested on its own (`edit-body.test.ts`).
 *
 * - **A fact kept in HubSpot** (the field map names a field for it) is changed in HubSpot, so Edit
 *   shows it without a control. One kept in Contour HQ, or that the server doesn't name, is changed
 *   here.
 * - **Only what changed is sent,** with the version last read. Focus follow-up is never sent for
 *   Client relations: a move to CR ends it on the server.
 */
import type {
  StrategyGroupKey,
  StrategyProject,
  StrategyProjectMove,
  StrategySource,
} from '@/api/hooks/strategy-projects'

/** The facts Edit changes, and whether each is changed here (kept in Contour HQ). */
type EditFact = 'group' | 'focus' | 'rating'

export function editableHere(sources: readonly StrategySource[], fact: EditFact): boolean {
  const source = sources.find((one) => one.fact === fact)
  return source === undefined || source.where === 'contour'
}

/** At least one of the facts is changed here: Edit shows. */
export function canEditHere(sources: readonly StrategySource[]): boolean {
  return (['group', 'focus', 'rating'] as const).some((fact) => editableHere(sources, fact))
}

export const NO_RATING = 'none'
export const RATINGS = [NO_RATING, '1', '2', '3', '4', '5'] as const
export type RatingChoice = (typeof RATINGS)[number]

export function ratingChoice(rating: number | null): RatingChoice {
  const choice = rating === null ? NO_RATING : String(rating)
  return RATINGS.find((one) => one === choice) ?? NO_RATING
}

/** What the form sends: only what changed, and the version last read. Null: nothing changed. */
export function moveBody(
  project: StrategyProject,
  picked: { group: StrategyGroupKey; focus: boolean; rating: RatingChoice },
): StrategyProjectMove | null {
  const body: StrategyProjectMove = { version: project.version }
  let changed = false
  if (picked.group !== project.group) {
    body.group = picked.group
    changed = true
  }
  // A move to CR ends Focus follow-up on the server: it is never sent for CR.
  if (picked.group === 'bd' && picked.focus !== project.focus) {
    body.focus = picked.focus
    changed = true
  }
  const rating = picked.rating === NO_RATING ? null : Number(picked.rating)
  if (rating !== project.rating) {
    body.rating = rating
    changed = true
  }
  return changed ? body : null
}
