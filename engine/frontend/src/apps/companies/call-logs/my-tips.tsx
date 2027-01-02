/**
 * Call tips (PLAN-V41 T3-8, choice 40): one folded line at the top of History, "What your best
 * calls share". A tab of its own would crowd a phone.
 *
 * - **Open, it is up to three tips,** each one line with its count ("You asked about the lease in
 *   6 of your 9 best calls."). Code counts; AI only names the habit. "Show the 6 calls" under a tip
 *   opens the calls it was seen in, each with its day, its company, its person and my own note.
 * - **Only the person sees theirs.** An Admin gets their own here too.
 * - **With none yet,** the same line opens on why, in the server's words, with how many calls I have.
 * - **Nothing at all** when the helper is off, for someone with no calls of their own here, and when
 *   the tips can't be read: they are an extra, and History under them says its own trouble.
 */
import { ChevronRight, Cpu, ExternalLink } from 'lucide-react'
import { useId } from 'react'
import { Link } from 'react-router'
import { useCallTips, type CallTip, type MyCallTips, type TipCall } from '@/api/hooks/call-tips'
import { useCan } from '@/auth/can'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { companyHref } from '@/components/next-step'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { safeHref } from '@/lib/safe-href'
import { cn } from '@/lib/utils'
import {
  BEST_CALLS_SHARE,
  noTipsWords,
  ONLY_YOU,
  showCallsWords,
  SOMEONE,
  tipCallDay,
  tipsWrittenWords,
  WHAT_IS_BEST,
} from './my-tips-words'
import { NEW_TAB, OPEN_IN_HUBSPOT } from './words'

/** A fold's own button: the chevron turns as it opens. */
function FoldButton({
  label,
  context,
  strong,
}: {
  label: string
  context?: string
  strong: boolean
}) {
  return (
    <CollapsibleTrigger asChild>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className={cn('group/fold -ml-3', !strong && 'font-normal text-muted-foreground')}
      >
        <ChevronRight
          aria-hidden="true"
          className="transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]/fold:rotate-90"
        />
        {label}
        {context ? <span className="sr-only">{context}</span> : null}
      </Button>
    </CollapsibleTrigger>
  )
}

/**
 * One call a tip was seen in. Under a finger the company's link is 44px tall (PLAN-V41 T3-9), and
 * its line has that much room of its own, so the link never lies over the one to HubSpot below it.
 */
function CallRow({ call, today }: { call: TipCall; today: string }) {
  const opensCompany = useCan('companies.companies')
  const opensHubSpot = useOpensHubSpot()
  const hubspot = opensHubSpot ? safeHref(call.hubspot_url) : null
  const company = call.company_name ?? SOMEONE
  const companyPage = opensCompany && call.company_key ? companyHref(call.company_key) : null
  return (
    <li
      data-slot="tip-call"
      className="grid gap-x-4 gap-y-0.5 py-2 @2xl:grid-cols-[--spacing(24)_minmax(0,1fr)_auto] @2xl:items-baseline"
    >
      <span className="text-caption text-muted-foreground tabular-nums">
        {tipCallDay(call, today)}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className={cn('break-words', companyPage && 'touch:py-3')}>
          {companyPage ? (
            <Link
              to={companyPage}
              className="rounded-sm text-foreground decoration-input underline-offset-4 hover:underline touch:py-3"
            >
              {company}
            </Link>
          ) : (
            <span className="text-foreground">{company}</span>
          )}
          {call.person_name ? (
            <span className="text-muted-foreground">, {call.person_name}</span>
          ) : null}
        </span>
        {call.note ? (
          <span className="text-caption break-words text-muted-foreground">{call.note}</span>
        ) : null}
      </span>
      {hubspot ? (
        <Button
          asChild
          variant="link"
          size="sm"
          className="justify-self-start px-0 text-caption font-normal text-muted-foreground"
        >
          <a href={hubspot} target="_blank" rel="noopener noreferrer nofollow">
            {OPEN_IN_HUBSPOT}
            <span className="sr-only">{`: the call with ${company} ${NEW_TAB}`}</span>
            <ExternalLink aria-hidden="true" className="size-3.5" />
          </a>
        </Button>
      ) : null}
    </li>
  )
}

/** One tip: its line, then its calls behind a fold of their own. */
function Tip({ tip, today }: { tip: CallTip; today: string }) {
  const wordsId = useId()
  return (
    <li className="px-4 py-3 sm:px-6">
      <Collapsible>
        <p id={wordsId} className="font-semibold text-pretty text-foreground">
          {tip.words}
        </p>
        {tip.calls.length > 0 ? (
          <>
            <FoldButton
              label={showCallsWords(tip.calls.length)}
              context={`: ${tip.words}`}
              strong={false}
            />
            <CollapsibleContent>
              <ul aria-labelledby={wordsId} className="@container flex flex-col divide-y">
                {tip.calls.map((call) => (
                  <CallRow key={call.key} call={call} today={today} />
                ))}
              </ul>
            </CollapsibleContent>
          </>
        ) : null}
      </Collapsible>
    </li>
  )
}

/** The states that have a line: the tips, or why there are none yet. */
function shows(tips: MyCallTips | undefined): tips is MyCallTips {
  if (!tips) return false
  if (tips.state === 'ready') return tips.tips.length > 0
  return tips.state === 'not_enough' || tips.state === 'waiting' || tips.state === 'none_found'
}

export function MyTips({ today }: { today: string }) {
  const headingId = useId()
  const { data: tips } = useCallTips()
  if (!shows(tips)) return null
  return (
    <Collapsible asChild>
      <section
        data-slot="call-tips"
        aria-labelledby={headingId}
        className="flex flex-col gap-2 text-ui"
      >
        <h2 id={headingId}>
          <FoldButton label={BEST_CALLS_SHARE} strong />
        </h2>
        <CollapsibleContent>
          <div className="flex flex-col gap-2">
            {tips.state === 'ready' ? (
              <>
                <p className="text-pretty text-muted-foreground">
                  {ONLY_YOU} {WHAT_IS_BEST}
                </p>
                <ul
                  aria-labelledby={headingId}
                  className="flex flex-col divide-y overflow-hidden rounded-lg border bg-card"
                >
                  {tips.tips.map((tip) => (
                    <Tip key={tip.words} tip={tip} today={today} />
                  ))}
                </ul>
                {tips.written_at ? (
                  <p className="inline-flex items-center gap-1.5 text-caption text-muted-foreground">
                    <Cpu aria-hidden="true" className="size-3.5 shrink-0" />
                    {tipsWrittenWords(tips.written_at, today)}
                  </p>
                ) : null}
              </>
            ) : (
              <p data-slot="no-tips" className="text-pretty text-muted-foreground">
                {noTipsWords(tips)} {ONLY_YOU}
              </p>
            )}
          </div>
        </CollapsibleContent>
      </section>
    </Collapsible>
  )
}
