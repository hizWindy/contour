/**
 * "Industries" on "Find new leads" (PLAN-V29 T2-2, choice 12): Levi's top 5 and PLAN-V34 T2-3's
 * ten more, 15 in all, from the run options, in the rules' order of value. Each one picked adds
 * one search in each place, for its companies hiring the roles it hires when it grows. None
 * picked, the run searches no industry (an automatic run searches all of them). The list and its
 * roles are TBC with Levi (PLAN-V29 L4, PLAN-V34 L2).
 *
 * Nothing to choose, nothing to scroll (7 Dec 2026, Al-khair: no mental fatigue in choosing or
 * scrolling). The card is the first on the page, and Levi's top 5 start picked (the server's
 * `default`, a smart default), so a person can go straight to Start. Folded, it shows only
 * those five and any other pick; "Show 10 more" opens the rest. A chip that was on show stays on
 * show until the list is folded again, so a chip never leaves from under the pointer. Each chip's
 * roles are in a tooltip and in words a screen reader hears. One quiet button lets go of every
 * pick ("Clear"), and, with none picked, brings the five back ("Pick top 5").
 *
 * When the picked industries don't all fit the run's search cap, the run keeps the first ones,
 * and the estimate says which it would leave out, in the cost box's notes beside Start. A choice
 * the server refuses ("Unknown industry ...", "List each industry once") shows under the list.
 */
import { ChevronDown } from 'lucide-react'
import { useState } from 'react'
import type { RunOptions } from '@/api/types'
import { ChipGroup } from '@/components/motion/chip-group'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { cn } from '@/lib/utils'
import { errorFor, orderIndustries, rolesWords, type StartForm } from './form'

/** Levi's top industries: the first ones in the rules' order (queries.yaml, PLAN-V29 T2-2). */
export const TOP_INDUSTRIES = 5

const GROUP_ID = 'industry-chips'

interface IndustryProps {
  options: RunOptions
  form: StartForm
  update: (changes: Partial<StartForm>) => void
  errors: Record<string, string>
}

export function IndustryChoices({ options, form, update, errors }: IndustryProps) {
  const industries = options.industries ?? []
  const error = errorFor(errors, 'industries')
  const top = industries.slice(0, TOP_INDUSTRIES).map((industry) => industry.id)
  const startsPicked = industries.some((industry) => industry.default)
  const [open, setOpen] = useState(false)
  // Folded, the chips on show are the top five, the picks when it was last folded and any pick
  // since, so letting go of a chip never makes it vanish.
  const [kept, setKept] = useState<readonly string[]>(() => form.industries)
  const shown = open
    ? industries
    : industries.filter(
        ({ id }) => top.includes(id) || kept.includes(id) || form.industries.includes(id),
      )
  const more = industries.length - shown.length
  const pick = (ids: readonly string[]): void => {
    update({ industries: orderIndustries(options, ids) })
  }

  return (
    <>
      <p className="text-caption text-muted-foreground">
        {startsPicked ? `Levi's top ${String(top.length)} start picked. ` : 'Optional. '}
        Each one adds a search in each place.
      </p>
      <div className="flex flex-col gap-3">
        <ChipGroup
          id={GROUP_ID}
          aria-label="Industries"
          aria-describedby={error ? 'industries-error' : undefined}
          hints
          options={shown.map((industry) => ({
            value: industry.id,
            label: industry.label,
            description:
              industry.roles.length > 0 ? `Hiring ${rolesWords(industry.roles)}` : undefined,
          }))}
          value={form.industries}
          onChange={pick}
        />
        {error ? <FieldError id="industries-error">{error}</FieldError> : null}
        <div className="flex flex-wrap items-center gap-2">
          {open || more > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-expanded={open}
              aria-controls={GROUP_ID}
              onClick={() => {
                if (open) {
                  setKept(form.industries)
                }
                setOpen(!open)
              }}
            >
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  'transition-transform duration-150 ease-standard',
                  open && 'rotate-180',
                )}
              />
              {open ? 'Show fewer' : `Show ${String(more)} more`}
            </Button>
          ) : null}
          {form.industries.length > 0 ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => {
                pick([])
              }}
            >
              Clear
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="ml-auto"
              onClick={() => {
                pick(top)
              }}
            >
              Pick top {top.length}
            </Button>
          )}
        </div>
      </div>
    </>
  )
}
