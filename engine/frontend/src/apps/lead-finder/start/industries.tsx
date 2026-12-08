/**
 * "Industries" on "Find new leads" (PLAN-V29 T2-2, choice 12): 15 industries from the run options,
 * in the rules' order of value. Each one picked adds one search in each place, for its companies
 * hiring the roles it hires when it grows. An automatic run searches all of them. The list and its
 * roles are TBC (PLAN-V29 L4, PLAN-V34 L2).
 *
 * One line until you want to change it (8 Dec 2026, Al-khair picked option 1 of the "Industries
 * picker: 3 ways" canvas). The card says how many are picked, whether that is the recommended set
 * (the server's `default`) or your own pick, and their names. Change opens a tick list in two
 * parts, Recommended and More, and Done folds it again. The card's height follows on a spring
 * (`SmoothHeight`), like a list opening on an iPhone, and the new content fades in and settles
 * 4px. No person is named on screen: the system recommends.
 *
 * At least one industry stays picked: the last tick can't be let go of, and a line says why. "Back
 * to recommended" brings the recommended set back. Each industry's roles are in a tooltip and in
 * words a screen reader hears.
 *
 * When the picked industries don't all fit the run's search cap, the run keeps the first ones, and
 * the estimate says which it would leave out, in the cost box's notes beside Start. A choice the
 * server refuses ("Unknown industry ...", "List each industry once") shows under the card.
 */
import { Pencil, RotateCcw } from 'lucide-react'
import { m } from 'motion/react'
import { useState } from 'react'
import type { IndustryOption, RunOptions } from '@/api/types'
import { SmoothHeight } from '@/components/motion/smooth-height'
import { springs } from '@/components/motion/springs'
import { useStill } from '@/components/motion/use-still'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldError, FieldLabel, FieldLegend, FieldSet } from '@/components/ui/field'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { errorFor, orderIndustries, rolesWords, type StartForm } from './form'

const TITLE_ID = 'industries-title'
const LIST_ID = 'industries-list'
const ERROR_ID = 'industries-error'

/** "1 industry", "5 industries". */
function industriesWords(count: number): string {
  return count === 1 ? '1 industry' : `${String(count)} industries`
}

interface IndustryProps {
  options: RunOptions
  form: StartForm
  update: (changes: Partial<StartForm>) => void
  errors: Record<string, string>
}

export function IndustryCard({ options, form, update, errors }: IndustryProps) {
  const industries = options.industries ?? []
  const error = errorFor(errors, 'industries')
  const [open, setOpen] = useState(false)
  // The card's first view is simply there; only a change the person makes fades in.
  const [changed, setChanged] = useState(false)
  const still = useStill()

  const picked = form.industries
  const recommended = industries.filter((industry) => industry.default)
  const more = industries.filter((industry) => !industry.default)
  const isRecommended =
    recommended.length > 0 &&
    picked.length === recommended.length &&
    recommended.every((industry) => picked.includes(industry.id))
  const names = industries.filter((industry) => picked.includes(industry.id))
  const describedBy = error ? ERROR_ID : undefined
  const enter = changed && !still ? { opacity: 0, y: -4 } : false

  const pick = (ids: readonly string[]): void => {
    update({ industries: orderIndustries(options, ids) })
  }
  const toggle = (id: string): void => {
    if (!picked.includes(id)) {
      pick([...picked, id])
    } else if (picked.length > 1) {
      pick(picked.filter((item) => item !== id))
    }
  }
  const ticks = (items: readonly IndustryOption[]) =>
    items.map((industry) => (
      <Tick
        key={industry.id}
        industry={industry}
        picked={picked.includes(industry.id)}
        // The last one picked stays picked: a run always searches at least one industry.
        locked={picked.length === 1 && picked.includes(industry.id)}
        onToggle={() => {
          toggle(industry.id)
        }}
      />
    ))

  return (
    <Card>
      <CardHeader>
        <CardTitle id={TITLE_ID} className="text-section font-semibold">
          Industries
        </CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          {open ? (
            'Tick the ones to search. Each one adds a search in each place.'
          ) : (
            <>
              <span>{picked.length > 0 ? industriesWords(picked.length) : 'None picked'}</span>
              {recommended.length > 0 && picked.length > 0 ? (
                <Badge>{isRecommended ? 'Recommended' : 'Your own pick'}</Badge>
              ) : null}
            </>
          )}
        </CardDescription>
        <CardAction>
          <Button
            type="button"
            variant="outline"
            size="sm"
            aria-expanded={open}
            aria-controls={open ? LIST_ID : undefined}
            onClick={() => {
              setChanged(true)
              setOpen(!open)
            }}
          >
            {open ? null : <Pencil aria-hidden="true" />}
            {open ? 'Done' : 'Change'}
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <SmoothHeight>
          {open ? (
            <m.div
              key="list"
              id={LIST_ID}
              role="group"
              aria-labelledby={TITLE_ID}
              aria-describedby={describedBy}
              initial={enter}
              animate={{ opacity: 1, y: 0 }}
              transition={springs.smooth}
              className="flex flex-col gap-4"
            >
              {recommended.length > 0 ? (
                <FieldSet>
                  <FieldLegend variant="label">Recommended</FieldLegend>
                  <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">{ticks(recommended)}</div>
                </FieldSet>
              ) : null}
              {more.length > 0 ? (
                <FieldSet>
                  <FieldLegend variant="label">{recommended.length > 0 ? 'More' : 'All'}</FieldLegend>
                  <div className="grid gap-x-4 gap-y-1 sm:grid-cols-2">{ticks(more)}</div>
                </FieldSet>
              ) : null}
              <div className="flex min-h-8 flex-wrap items-center justify-between gap-2 border-t pt-3">
                <p className="text-caption text-muted-foreground">
                  {picked.length === 1
                    ? '1 picked. Keep at least one industry.'
                    : `${String(picked.length)} picked`}
                </p>
                {recommended.length > 0 && !isRecommended ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      pick(recommended.map((industry) => industry.id))
                    }}
                  >
                    <RotateCcw aria-hidden="true" />
                    Back to recommended
                  </Button>
                ) : null}
              </div>
            </m.div>
          ) : (
            <m.div
              key="summary"
              initial={enter}
              animate={{ opacity: 1, y: 0 }}
              transition={springs.smooth}
            >
              {names.length > 0 ? (
                <ul
                  aria-label="Picked industries"
                  aria-describedby={describedBy}
                  className="flex flex-wrap gap-x-2 gap-y-1 text-ui"
                >
                  {names.map((industry, index) => (
                    <li key={industry.id} className="flex gap-2">
                      {industry.label}
                      {/* After the name, so a line that wraps ends with the dot, never starts with one. */}
                      {index < names.length - 1 ? (
                        <span aria-hidden="true" className="text-muted-foreground">
                          ·
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p aria-describedby={describedBy} className="text-ui text-muted-foreground">
                  No industry is picked, so the run searches none. Change to pick one.
                </p>
              )}
            </m.div>
          )}
        </SmoothHeight>
        {error ? <FieldError id={ERROR_ID}>{error}</FieldError> : null}
      </CardContent>
    </Card>
  )
}

interface TickProps {
  industry: IndustryOption
  picked: boolean
  locked: boolean
  onToggle: () => void
}

/** One industry in the tick list, with its roles in a tooltip and for a screen reader. */
function Tick({ industry, picked, locked, onToggle }: TickProps) {
  const id = `industry-${industry.id}`
  const roles = industry.roles.length > 0 ? `Hiring ${rolesWords(industry.roles)}` : undefined
  const row = (
    <Field orientation="horizontal">
      <Checkbox
        id={id}
        checked={picked}
        disabled={locked}
        aria-description={roles}
        onCheckedChange={onToggle}
      />
      <FieldLabel htmlFor={id} className="font-normal">
        {industry.label}
      </FieldLabel>
    </Field>
  )
  if (!roles) {
    return row
  }
  // A short wait, so moving down the list to tick one doesn't flash every hint.
  return (
    <Tooltip delayDuration={600}>
      <TooltipTrigger asChild>{row}</TooltipTrigger>
      <TooltipContent>{roles}</TooltipContent>
    </Tooltip>
  )
}
