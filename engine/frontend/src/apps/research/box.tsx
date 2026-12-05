/**
 * The box at the top of Research (PLAN-V29 T3-3, choices 18 and 19): "Research a company".
 *
 * - **One wide search bar** (PLAN-V32 T3-5, choice 33, TBC at the look): the company's name, with
 *   its city and website under "More details". That is closed at first, and open when the city or
 *   the website has a value, like from a "Research again" link. Closed with a value in it, it says
 *   the value ("More details: Perth"), so nothing the box asks with is out of sight.
 * - **The company:** a name, plus a city or a website if known. 250ms after the last key (or at
 *   once on Enter) the company goes in the address, and the box asks what we already have on it
 *   (`GET /current`): free, with no Claude request. A link that comes with the company filled in,
 *   like Home's box or "Research again", asks at once.
 * - **What we already have:** first what we know of it, line by line as the Assistant's research
 *   card says it, each with its source's link (`known`, T3-4: HubSpot's view, then, for people
 *   with a Lead Finder tick, its lead card and Property Daily's lease end and size); then a
 *   research of it going now ("Being researched now", with Follow it), its current report
 *   ("Research: 3 days ago", with its result and Open the report; an older one says it is older
 *   than the days a report stays fresh), or nothing yet.
 * - **The one question,** because it spends money: the server's own words, like "Research
 *   Northwind? About US$0.40.", with Start research. Not while one is going: starting would give
 *   that one back. A Viewer reads what we have, and gets the viewers' words instead.
 * - **One Navy button,** the next step: Follow it while one is going, Open the report while the
 *   current one is fresh (it opens at once, choice 19), else Start research. Opened by a report's
 *   "Research again", Start research is the next step, fresh or not.
 * - **The start** sends the box's Idempotency-Key, one for each company asked about, so a double
 *   press starts one research. Then the report's page opens, where each finding shows as it
 *   arrives. A refusal (403, 404, 409, 422, 503) shows the problem's own words, and nothing starts.
 * - **While the next answer loads,** the last one stays, dimmed, and starts nothing, so the box
 *   never jumps and never starts a research of a name that was being typed.
 */
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, CircleAlert, FileText, Search } from 'lucide-react'
import {
  useEffect,
  useEffectEvent,
  useId,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { toast } from 'sonner'
import { newIdempotencyKey, toApiProblem } from '@/api/client'
import {
  researchKeys,
  startResearch,
  useCurrentReport,
  type CurrentAsk,
} from '@/api/hooks/research'
import type { CurrentReport, ReportRow, ResearchFact } from '@/api/types'
import { useCanWrite, useIsViewer, usePlatformAdminName, viewerReadOnlyWords } from '@/auth/can'
import { ErrorState } from '@/components/error-state'
import { ResultBadge } from '@/components/result-badge'
import { PendingText } from '@/components/skeletons'
import { SourceLink } from '@/components/source-link'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useDebounced } from '@/hooks/useDebounced'
import { cn } from '@/lib/utils'
import {
  CITY_MAX,
  currentAsk,
  isAgain,
  NAME_MAX,
  readAsk,
  reportPath,
  SETTLE_MS,
  startBody,
  WEBSITE_MAX,
  writeAsk,
  type CompanyAsk,
} from './params'
import {
  BOX_HINT,
  BOX_TITLE,
  CHECKING,
  CITY_LABEL,
  CITY_PLACEHOLDER,
  foldedWords,
  FOLLOW_IT,
  goingWords,
  KNOWN_LABEL,
  MORE_DETAILS,
  NAME_LABEL,
  NAME_PLACEHOLDER,
  NOTHING_YET,
  olderWords,
  OPEN_REPORT,
  READ_FAILED,
  researchedWords,
  START_RESEARCH,
  STARTING,
  WEBSITE_LABEL,
  WEBSITE_PLACEHOLDER,
  WHAT_WE_KNOW,
} from './words'

/** A city or a website to ask with: "More details" opens to show it. */
function hasDetails(ask: CompanyAsk): boolean {
  return ask.city.trim() !== '' || ask.website.trim() !== ''
}

/** One company asked about, as a string: the same company gives the same text. */
function askKey(ask: CurrentAsk | null): string {
  return ask === null ? '' : JSON.stringify(ask)
}

/** The problem's own plain words: its title, then what to do. */
function problemLine(error: unknown): string {
  const problem = toApiProblem(error)
  return [problem.title, problem.detail].filter(Boolean).join('. ')
}

/** "A research of Northwind was already going, so this is it." (TBC) */
function alreadyGoingWords(name: string): string {
  return `A research of ${name} was already going, so this is it.`
}

/** One line of what we have: an icon, the words, and the action at the right (under, on a phone). */
function Line({
  icon,
  children,
  action,
}: {
  icon: ReactNode
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <p className="flex min-w-0 flex-1 basis-64 items-start gap-2 text-ui text-foreground">
        <span aria-hidden="true" className="flex h-5 shrink-0 items-center">
          {icon}
        </span>
        <span className="min-w-0 text-pretty">{children}</span>
      </p>
      {action ? <div className="flex shrink-0 items-center gap-2">{action}</div> : null}
    </div>
  )
}

/**
 * What we know of the company, free, each line as the server wrote it, with its source's link
 * where there is one. A report line is left out: the report's own line below says it once.
 */
function Known({ known }: { known: readonly ResearchFact[] }) {
  const lines = known.filter((fact) => fact.kind !== 'report')
  if (lines.length === 0) return null
  return (
    <ul aria-label={KNOWN_LABEL} data-slot="research-known" className="flex flex-col gap-1.5">
      {lines.map((fact) => (
        <li key={`${fact.kind}:${fact.text}`} className="text-ui text-pretty text-foreground">
          {fact.text}
          {fact.url ? (
            <>
              {' '}
              <SourceLink href={fact.url} className="text-caption" />
            </>
          ) : null}
        </li>
      ))}
    </ul>
  )
}

/** A still dot in the progress colour: something is going (DESIGN.md: nothing pulses). */
function LiveDot() {
  return <span className="mx-1 size-2 shrink-0 rounded-xs bg-progress" />
}

interface AnswerProps {
  answer: CurrentReport
  /** The answer is for another company than the one in the box now (still loading). */
  stale: boolean
  /** A report's "Research again" opened the box: a new research is what was asked for. */
  again: boolean
  canStart: boolean
  starting: boolean
  onStart: () => void
  viewerWords: string | null
}

/** What we already have, and the one question (see the module text). */
function Answer({ answer, stale, again, canStart, starting, onStart, viewerWords }: AnswerProps) {
  const { running, report, fresh } = answer
  const openIsMain = running === null && report !== null && (!canStart || (fresh && !again))
  return (
    <div
      className={cn('flex flex-col gap-3', stale && 'opacity-60')}
      aria-busy={stale || undefined}
    >
      <Known known={answer.known ?? []} />
      {running ? <Going row={running} /> : null}
      {report ? (
        <Line
          icon={<FileText className="size-4 text-muted-foreground" />}
          action={
            <Button asChild variant={openIsMain ? 'default' : 'outline'}>
              <Link to={reportPath(report.id)}>{OPEN_REPORT}</Link>
            </Button>
          }
        >
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>{researchedWords(report)}</span>
            {report.result ? <ResultBadge result={report.result} /> : null}
            {fresh ? null : (
              <span className="text-muted-foreground">{olderWords(answer.reuse_days)}</span>
            )}
          </span>
        </Line>
      ) : running ? null : (
        <p className="font-serif text-ui text-muted-foreground">{NOTHING_YET}</p>
      )}
      {running ? null : canStart ? (
        <Line
          icon={<span className="size-4" />}
          action={
            <Button
              type="button"
              variant={openIsMain ? 'outline' : 'default'}
              disabled={stale || starting}
              onClick={onStart}
            >
              {starting ? STARTING : START_RESEARCH}
            </Button>
          }
        >
          <span className="font-semibold">{answer.question}</span>
        </Line>
      ) : viewerWords ? (
        <p className="text-ui text-muted-foreground">{viewerWords}</p>
      ) : null}
    </div>
  )
}

/** A research of the company going now, with Follow it. */
function Going({ row }: { row: ReportRow }) {
  return (
    <Line
      icon={<LiveDot />}
      action={
        <Button asChild>
          <Link to={reportPath(row.id)}>{FOLLOW_IT}</Link>
        </Button>
      }
    >
      {goingWords(row)}
    </Line>
  )
}

/** The line a screen reader hears once the answer is in: the next step, in a sentence. */
function spokenOf(answer: CurrentReport, canStart: boolean): string {
  if (answer.running) return goingWords(answer.running)
  if (answer.report && answer.fresh) return researchedWords(answer.report)
  return canStart ? answer.question : answer.report ? researchedWords(answer.report) : NOTHING_YET
}

export function ResearchBox() {
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const client = useQueryClient()
  const canStart = useCanWrite('companies.research')
  const viewer = useIsViewer()
  const platformAdminName = usePlatformAdminName()
  const titleId = useId()
  const nameId = useId()
  const cityId = useId()
  const websiteId = useId()

  // The address holds the company asked about; the fields hold what is typed.
  const inAddress = readAsk(params)
  const addressKey = writeAsk(new URLSearchParams(), inAddress).toString()
  const [typed, setTyped] = useState<CompanyAsk>(inAddress)
  // "More details": closed at first, open when the city or the website has a value.
  const [details, setDetails] = useState(() => hasDetails(inAddress))
  // The address changed by itself (Back, a link): the fields follow it, and a city or a website
  // it brings shows.
  const [outside, setOutside] = useState(addressKey)
  if (addressKey !== outside) {
    setOutside(addressKey)
    if (writeAsk(new URLSearchParams(), typed).toString() !== addressKey) {
      setTyped(inAddress)
      if (hasDetails(inAddress)) setDetails(true)
    }
  }
  const folded = details ? '' : foldedWords(typed.city, typed.website)

  const writeAddress = (ask: CompanyAsk): void => {
    if (writeAsk(new URLSearchParams(), ask).toString() === addressKey) return
    setParams((current) => writeAsk(current, ask), { replace: true, preventScrollReset: true })
  }
  const writeSettled = useEffectEvent((ask: CompanyAsk) => {
    writeAddress(ask)
  })
  const settled = useDebounced(typed, SETTLE_MS)
  useEffect(() => {
    writeSettled(settled)
  }, [settled])

  const asked = currentAsk(inAddress)
  const current = useCurrentReport(asked)
  const answer = current.data
  // The answer on screen is for what is typed now, and it isn't the last one kept while the next loads.
  const stale = current.isPlaceholderData || askKey(currentAsk(typed)) !== askKey(asked)

  // One Idempotency-Key for each company asked about: a second press sends the same one.
  const [keyed, setKeyed] = useState(() => ({ ask: askKey(asked), key: newIdempotencyKey() }))
  if (keyed.ask !== askKey(asked)) setKeyed({ ask: askKey(asked), key: newIdempotencyKey() })

  const start = useMutation({
    mutationFn: (variables: { body: ReturnType<typeof startBody>; key: string }) =>
      startResearch(variables.body, variables.key),
    onSuccess: (started) => {
      void client.invalidateQueries({ queryKey: researchKeys.lists() })
      void client.invalidateQueries({ queryKey: researchKeys.currents() })
      if (!started.started) toast(alreadyGoingWords(started.report.company))
      void navigate(reportPath(started.report.id))
    },
  })

  const onStart = (): void => {
    if (asked === null || stale || start.isPending) return
    start.mutate({ body: startBody(asked), key: keyed.key })
  }

  const onSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    writeAddress(typed)
  }
  // Enter in any field asks at once (a form of three fields has no Enter of its own).
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>): void => {
    if (event.key !== 'Enter' || !(event.target instanceof HTMLInputElement)) return
    event.preventDefault()
    writeAddress(typed)
  }

  const change = (changes: Partial<CompanyAsk>): void => {
    start.reset()
    setTyped((before) => ({
      ...before,
      ...changes,
      // Another name means another company: a HubSpot company it came with no longer holds.
      hubspotId:
        changes.company !== undefined && changes.company !== before.company
          ? null
          : before.hubspotId,
    }))
  }

  let shown: ReactNode
  if (asked === null) {
    shown = <p className="text-ui text-muted-foreground">{BOX_HINT}</p>
  } else if (current.isError && !answer) {
    shown = (
      <ErrorState
        error={current.error}
        context={READ_FAILED}
        onRetry={() => void current.refetch()}
      />
    )
  } else if (!answer) {
    shown = <PendingText label={CHECKING} className="w-80" />
  } else {
    shown = (
      <Answer
        answer={answer}
        stale={stale}
        again={isAgain(params)}
        canStart={canStart}
        starting={start.isPending}
        onStart={onStart}
        viewerWords={viewer ? viewerReadOnlyWords(platformAdminName) : null}
      />
    )
  }

  return (
    <Card aria-labelledby={titleId} role="region" className="gap-4 px-6">
      <h2 id={titleId} className="text-section font-semibold text-foreground">
        {BOX_TITLE}
      </h2>
      <form
        onSubmit={onSubmit}
        onKeyDown={onKeyDown}
        aria-labelledby={titleId}
        className="flex flex-col gap-2"
      >
        {/* One wide search bar: its label is for a screen reader, and its placeholder says what to type. */}
        <div className="relative">
          <Label htmlFor={nameId} className="sr-only">
            {NAME_LABEL}
          </Label>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={nameId}
            value={typed.company}
            placeholder={NAME_PLACEHOLDER}
            autoComplete="off"
            enterKeyHint="search"
            maxLength={NAME_MAX}
            className="h-11 bg-background pl-10 text-body touch:h-12"
            onChange={(event) => {
              change({ company: event.target.value })
            }}
          />
        </div>
        <Collapsible open={details} onOpenChange={setDetails}>
          <CollapsibleTrigger className="group flex w-fit max-w-full items-center gap-1.5 rounded-md py-1 pr-2 text-left text-ui text-muted-foreground transition-colors hover:text-foreground touch:min-h-11">
            <ChevronDown
              aria-hidden="true"
              className="size-4 shrink-0 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=closed]:-rotate-90"
            />
            <span className="min-w-0 truncate">
              {MORE_DETAILS}
              {folded ? `: ${folded}` : null}
            </span>
          </CollapsibleTrigger>
          <CollapsibleContent className="grid gap-3 pt-2 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={cityId}>{CITY_LABEL}</Label>
              <Input
                id={cityId}
                value={typed.city}
                placeholder={CITY_PLACEHOLDER}
                autoComplete="off"
                enterKeyHint="search"
                maxLength={CITY_MAX}
                onChange={(event) => {
                  change({ city: event.target.value })
                }}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={websiteId}>{WEBSITE_LABEL}</Label>
              <Input
                id={websiteId}
                value={typed.website}
                placeholder={WEBSITE_PLACEHOLDER}
                autoComplete="off"
                inputMode="url"
                enterKeyHint="search"
                maxLength={WEBSITE_MAX}
                onChange={(event) => {
                  change({ website: event.target.value })
                }}
              />
            </div>
          </CollapsibleContent>
        </Collapsible>
      </form>
      <section aria-label={WHAT_WE_KNOW} className="border-t pt-4">
        {shown}
      </section>
      {start.isError ? (
        <p role="alert" className="flex items-start gap-2 text-ui text-foreground">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-destructive" />
          {problemLine(start.error)}
        </p>
      ) : null}
      <p role="status" className="sr-only">
        {answer && !stale ? spokenOf(answer, canStart) : ''}
      </p>
    </Card>
  )
}
