/**
 * The Research card on Home (PLAN-V29 T3-3): a box that opens Research with the name typed in, and
 * the newest reports, each a link to its page. It shows only to a person who sees Research.
 *
 * It asks for the Research page's own first page of reports (the same request), so opening
 * Research from here finds its list at once. This card is in the first visit: it imports each part
 * from its own file.
 */
import { ArrowRight, Search, Telescope } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router'
import { useReports } from '@/api/hooks/research'
import type { ReportRow } from '@/api/types'
import { Pending } from '@/components/skeletons'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { formatRelative } from '@/lib/format'
import { TIER_LABELS, isTier, resultLabel } from '@/lib/labels'
import { cn } from '@/lib/utils'
import { TONE_CLASSES } from '@/shell/tone'
import { HOME_REPORTS, NAME_MAX, RESEARCH_PATH, reportPath, researchHref } from './params'
import {
  BOX_TITLE,
  FAILED_WORD,
  HOME_FAILED,
  HOME_NEWEST,
  HOME_NONE,
  LOADING_REPORTS,
  NAME_LABEL,
  OPEN_RESEARCH,
  RESEARCH_NAME,
  RUNNING_WORD,
} from './names'

const TITLE_ID = 'home-research'
/** How many of the newest reports the card lists. */
export const HOME_SHOWN = 3

/** Where a report stands, in a word or two: its tier once done (A, B or C), else its result. */
function standing(row: ReportRow): string {
  if (row.status === 'running') return RUNNING_WORD
  if (row.status === 'failed') return FAILED_WORD
  if (isTier(row.tier) && row.tier !== 'discard') return `Tier ${TIER_LABELS[row.tier]}`
  return row.result ? resultLabel(row.result) : ''
}

/** The box: Enter opens Research with the name in its box, which looks it up at once. */
function HomeBox() {
  const navigate = useNavigate()
  const inputId = useId()
  const [text, setText] = useState('')
  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void navigate(researchHref({ company: text.trim() }))
  }
  return (
    <form aria-label={BOX_TITLE} onSubmit={onSubmit} className="flex flex-col gap-1.5">
      <label htmlFor={inputId} className="text-caption text-muted-foreground">
        {BOX_TITLE}
      </label>
      <div className="relative">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          id={inputId}
          type="search"
          value={text}
          placeholder={NAME_LABEL}
          autoComplete="off"
          enterKeyHint="go"
          maxLength={NAME_MAX}
          onChange={(event) => {
            setText(event.target.value)
          }}
          className="pl-9"
        />
      </div>
    </form>
  )
}

function Newest() {
  const reports = useReports(HOME_REPORTS)
  if (reports.isPending) {
    // The rows' own size, so nothing jumps when they come.
    return (
      <Pending label={LOADING_REPORTS}>
        <div className="flex flex-col gap-1.5">
          <Skeleton className="h-4 w-28" />
          {Array.from({ length: HOME_SHOWN }, (_, index) => (
            <Skeleton key={index} className="h-10 w-full" />
          ))}
        </div>
      </Pending>
    )
  }
  if (reports.isError) return <p className="text-ui text-muted-foreground">{HOME_FAILED}</p>
  const rows = reports.data.items.slice(0, HOME_SHOWN)
  if (rows.length === 0) {
    return <p className="font-serif text-ui text-muted-foreground">{HOME_NONE}</p>
  }
  return (
    <section aria-labelledby="home-research-newest" className="flex flex-col gap-1.5">
      <h3 id="home-research-newest" className="text-caption text-muted-foreground">
        {HOME_NEWEST}
      </h3>
      <ul className="-mx-2 flex flex-col">
        {rows.map((row) => (
          <li key={row.id}>
            <Link
              to={reportPath(row.id)}
              className="flex min-h-10 items-baseline gap-2 rounded-md px-2 py-1.5 text-ui transition-colors duration-150 hover:bg-muted touch:min-h-12"
            >
              <span className="min-w-0 flex-1 truncate font-semibold text-foreground">
                {row.company}
              </span>
              <span className="shrink-0 text-caption text-muted-foreground">
                {[standing(row), formatRelative(row.created_at)].filter(Boolean).join(' · ')}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

export function ResearchHomeCard() {
  return (
    <Card role="region" aria-labelledby={TITLE_ID} className="h-full gap-5">
      <div className="flex items-center gap-3 px-6">
        <span
          aria-hidden="true"
          className={cn(
            'flex size-10 shrink-0 items-center justify-center rounded-lg',
            TONE_CLASSES.companies.tile,
          )}
        >
          <Telescope className="size-5" />
        </span>
        <h2 id={TITLE_ID} className="flex-1 text-section font-semibold text-foreground">
          {RESEARCH_NAME}
        </h2>
        <Link
          to={RESEARCH_PATH}
          aria-label={OPEN_RESEARCH}
          className="inline-flex shrink-0 items-center gap-1 rounded-sm text-ui text-link underline-offset-4 hover:underline"
        >
          Open
          <ArrowRight aria-hidden="true" className="size-4" />
        </Link>
      </div>
      <div className="flex flex-col gap-5 px-6">
        <HomeBox />
        <Newest />
      </div>
    </Card>
  )
}
