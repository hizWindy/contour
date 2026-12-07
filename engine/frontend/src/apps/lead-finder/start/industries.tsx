/**
 * "Industries" on "Find new leads" (PLAN-V29 T2-2, choice 12), under the signs: Levi's top 5 and
 * PLAN-V34 T2-3's ten more, 15 in all, from the run options, in the rules' order of value. Each
 * one picked adds one search in each place, for its companies hiring the roles it hires when it
 * grows. It is optional: none picked, the run searches no industry (an automatic run searches all
 * of them). The list and its roles are TBC with Levi (PLAN-V29 L4, PLAN-V34 L2).
 *
 * Quick to pick (7 Dec 2026, Al-khair: the 15 checkboxes, each with its roles under it, took a
 * screen of scrolling). The industries are chips with their names only, so all 15 fit in a few
 * rows. "Pick top 5" adds Levi's five (the first five) to the picks, and "Clear" lets go of every
 * pick. Each
 * chip's roles are its screen-reader hint, and the picked ones list their roles under the chips,
 * so what each pick adds is still in view.
 *
 * When the picked industries don't all fit the run's search cap, the run keeps the first ones,
 * and the estimate says which it would leave out, in the cost box's notes beside Start. A choice
 * the server refuses ("Unknown industry ...", "List each industry once") shows under the list.
 */
import type { RunOptions } from '@/api/types'
import { ChipGroup } from '@/components/motion/chip-group'
import { ListExit, ListExitItem } from '@/components/motion/list-exit'
import { Reveal } from '@/components/motion/reveal'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { errorFor, orderIndustries, rolesWords, type StartForm } from './form'

/** Levi's top industries: the first ones in the rules' order (queries.yaml, PLAN-V29 T2-2). */
export const TOP_INDUSTRIES = 5

interface IndustryProps {
  options: RunOptions
  form: StartForm
  update: (changes: Partial<StartForm>) => void
  errors: Record<string, string>
}

export function IndustryChoices({ options, form, update, errors }: IndustryProps) {
  const industries = options.industries ?? []
  const error = errorFor(errors, 'industries')
  const picked = industries.filter((industry) => form.industries.includes(industry.id))
  const top = industries.slice(0, TOP_INDUSTRIES).map((industry) => industry.id)
  const topPicked = top.every((id) => form.industries.includes(id))
  const pick = (ids: readonly string[]): void => {
    update({ industries: orderIndustries(options, ids) })
  }

  return (
    <>
      <p className="text-caption text-muted-foreground">
        Optional. Each one adds a search in each place, for companies in that industry that are
        hiring.
      </p>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-ui text-muted-foreground tabular-nums">
            {picked.length === 0
              ? 'None picked'
              : `${String(picked.length)} of ${String(industries.length)} picked`}
          </p>
          <div className="flex items-center gap-1">
            {industries.length > TOP_INDUSTRIES ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={topPicked}
                onClick={() => {
                  pick([...form.industries, ...top])
                }}
              >
                Pick top {TOP_INDUSTRIES}
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={picked.length === 0}
              onClick={() => {
                pick([])
              }}
            >
              Clear
            </Button>
          </div>
        </div>
        <ChipGroup
          aria-label="Industries"
          aria-describedby={error ? 'industries-error' : undefined}
          options={industries.map((industry) => ({
            value: industry.id,
            label: industry.label,
            description:
              industry.roles.length > 0 ? `Hiring ${rolesWords(industry.roles)}` : undefined,
          }))}
          value={form.industries}
          onChange={pick}
        />
        {/* What each pick adds: its roles, one line each. A row fades in when picked and out
            when let go, and the rows under it glide (no height animation). Empty, it takes no
            room. */}
        <ListExit
          aria-label="What your picks search for"
          className="flex flex-col gap-1 empty:hidden"
        >
          {picked.map((industry) => (
            <ListExitItem key={industry.id}>
              <Reveal className="text-caption text-muted-foreground">
                <span className="font-semibold text-foreground">{industry.label}</span>
                {industry.roles.length > 0 ? `: hiring ${rolesWords(industry.roles)}` : null}
              </Reveal>
            </ListExitItem>
          ))}
        </ListExit>
        {error ? <FieldError id="industries-error">{error}</FieldError> : null}
      </div>
    </>
  )
}
