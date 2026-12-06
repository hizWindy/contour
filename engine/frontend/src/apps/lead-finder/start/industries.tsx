/**
 * "Industries" on "Find new leads" (PLAN-V29 T2-2, choice 12), under the signs: Levi's top 5 and
 * PLAN-V34 T2-3's ten more, 15 in all, from the run options, in the rules' order of value. Each
 * one picked adds one search in each place, for its companies hiring the roles it hires when it
 * grows, and each shows those roles as its hint. It is optional: none picked, the run searches no
 * industry (an automatic run searches all of them). The list and its roles are TBC with Levi
 * (PLAN-V29 L4, PLAN-V34 L2).
 *
 * When the picked industries don't all fit the run's search cap, the run keeps the first ones,
 * and the estimate says which it would leave out, in the cost box's notes beside Start. A choice
 * the server refuses ("Unknown industry ...", "List each industry once") shows under the list.
 */
import type { RunOptions } from '@/api/types'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { errorFor, rolesWords, toggleIndustry, type StartForm } from './form'

interface IndustryProps {
  options: RunOptions
  form: StartForm
  update: (changes: Partial<StartForm>) => void
  errors: Record<string, string>
}

export function IndustryChoices({ options, form, update, errors }: IndustryProps) {
  const industries = options.industries ?? []
  const error = errorFor(errors, 'industries')
  return (
    <>
      <p className="text-caption text-muted-foreground">
        Optional. Each one adds a search in each place, for companies in that industry that are
        hiring.
      </p>
      <div
        role="group"
        aria-label="Industries"
        aria-describedby={error ? 'industries-error' : undefined}
        className="grid gap-3 sm:grid-cols-2"
      >
        {industries.map((industry) => {
          const id = `industry-${industry.id}`
          return (
            <Field key={industry.id} orientation="horizontal" className="items-start">
              <Checkbox
                id={id}
                className="mt-0.5"
                checked={form.industries.includes(industry.id)}
                aria-describedby={industry.roles.length > 0 ? `${id}-roles` : undefined}
                onCheckedChange={() => {
                  update({ industries: toggleIndustry(options, form.industries, industry.id) })
                }}
              />
              <div className="flex flex-col gap-0.5">
                <FieldLabel htmlFor={id} className="font-normal">
                  {industry.label}
                </FieldLabel>
                {industry.roles.length > 0 ? (
                  <FieldDescription id={`${id}-roles`}>
                    Hiring {rolesWords(industry.roles)}
                  </FieldDescription>
                ) : null}
              </div>
            </Field>
          )
        })}
      </div>
      {error ? <FieldError id="industries-error">{error}</FieldError> : null}
    </>
  )
}
