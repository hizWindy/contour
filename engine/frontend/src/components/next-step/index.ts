/**
 * The next step on a row (PLAN-V31 choice 35, T4-2), shared by Reporting's "Do next" and the Deals
 * list. How to use it is at the top of `steps.ts`.
 */
export { useNextStepAccess } from './access'
export { NextStepButton, type NextStepButtonProps } from './button'
export {
  companyHref,
  dealNextStep,
  dealPageHref,
  NEXT_STEP_LABELS,
  placeOf,
  prepHref,
  type NextStepAccess,
  type NextStepAction,
  type NextStepId,
  type NextStepKind,
  type NextStepPlace,
  type NextStepTarget,
} from './steps'
