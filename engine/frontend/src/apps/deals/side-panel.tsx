/**
 * The side panel of a deal's page (PLAN-V32 choice 15): one box, about 40% of the width beside the
 * left column (under it on a phone), in three parts split by thin lines.
 *
 * - **Risks · 2:** only the flagged checks, each in its words with a Terracotta mark. The clear
 *   ones fold into one line, "6 other checks clear", with a tick; a check that can't say yet, like
 *   "Needs HubSpot contacts", stays as a quiet line. Their actions are the steps on the left. A
 *   check that never counts toward the rating (PLAN-V40 T1-3: no meeting, one person reached, a
 *   close date after the lease ends) says so under its words.
 * - **People:** each contact on the deal, with their last call and how it went: "Dana Reid, COO ·
 *   last tried 2 Nov, no answer". Today's words stay for a deal with no contacts, or contacts not
 *   copied from HubSpot yet.
 * - **In HubSpot:** the next step, the last contact and the deal overview, then "Open in HubSpot"
 *   (hidden for a person with no HubSpot user). Every field is in "All HubSpot fields" at the
 *   bottom.
 */
import { ArrowUpRight, CircleCheck, CircleDashed, OctagonAlert } from 'lucide-react'
import type { ReactNode } from 'react'
import type { DealCheck, DealOut } from '@/api/types'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { formatShortDate } from '@/lib/format'
import { safeHref } from '@/lib/safe-href'
import { firstUpper } from './words'
import {
  clearWords,
  IN_HUBSPOT,
  NEW_TAB,
  NOT_IN_RATING,
  OPEN_IN_HUBSPOT,
  PEOPLE,
  personCallWords,
  risksTitle,
} from './page-words'

/** A part of the panel: its heading and what it says. */
function Part({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2 px-4 py-4 sm:px-5">
      <h2 id={id} className="text-ui font-semibold text-balance">
        {title}
      </h2>
      {children}
    </section>
  )
}

/** The flags first, then the checks that can't say yet, then how many are clear. */
export function Risks({ checks }: { checks: readonly DealCheck[] }) {
  const flags = checks.filter((check) => check.state === 'flag')
  const waiting = checks.filter(
    (check) => (check.state === 'needs_contacts' || check.state === 'not_known') && check.words,
  )
  const clear = checks.filter((check) => check.state === 'clear').length
  return (
    <Part id="deal-risks" title={risksTitle(flags.length)}>
      {flags.length > 0 ? (
        <ul aria-label="What the checks flag" className="flex flex-col gap-1.5 text-ui">
          {flags.map((check) => (
            <li key={check.id} data-check={check.id} className="flex items-start gap-2">
              <OctagonAlert
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0 text-destructive"
              />
              <span className="flex min-w-0 flex-col">
                <span>{check.words}</span>
                {check.counts === false ? (
                  <span className="text-caption text-muted-foreground">{NOT_IN_RATING}</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {waiting.map((check) => (
        <p
          key={check.id}
          data-check={check.id}
          className="flex items-start gap-2 text-caption text-muted-foreground"
        >
          <CircleDashed aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {check.words}
        </p>
      ))}
      {clear > 0 ? (
        <p className="flex items-center gap-2 text-caption text-muted-foreground">
          <CircleCheck aria-hidden="true" className="size-3.5 shrink-0 text-pass" />
          {clearWords(clear, flags.length, checks.length)}
        </p>
      ) : null}
    </Part>
  )
}

export function People({ deal, today }: { deal: DealOut; today: string }) {
  const contacts = deal.contacts
  return (
    <Part id="deal-people" title={PEOPLE}>
      {contacts === null ? (
        <p className="text-ui text-muted-foreground">
          HubSpot&apos;s contacts aren&apos;t in our copy yet.
        </p>
      ) : contacts.length === 0 ? (
        <p className="text-ui text-muted-foreground">No contacts on this deal.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-ui">
          {contacts.map((person, index) => (
            <li key={`${String(index)}-${person.name ?? ''}`} className="min-w-0">
              <span className="font-semibold">{person.name ?? 'Name not given'}</span>
              {person.job_title ? `, ${person.job_title}` : null}
              <span className="text-muted-foreground">
                {' · '}
                {personCallWords(person, today)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Part>
  )
}

/** One of HubSpot's fields: its name, then its value, or "Not set". */
function Fact({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="flex min-w-0 flex-col">
      <dt className="text-caption text-muted-foreground">{label}</dt>
      <dd className={value ? 'break-words' : 'text-muted-foreground'}>{value ?? 'Not set'}</dd>
    </div>
  )
}

export function InHubSpot({ deal, today }: { deal: DealOut; today: string }) {
  const opens = useOpensHubSpot()
  const href = opens ? safeHref(deal.deal.hubspot_url) : null
  const overview = deal.fields.find((field) => field.id === 'deal_overview')
  const last = deal.deal.last_contact
  return (
    <Part id="deal-in-hubspot" title={IN_HUBSPOT}>
      <dl className="flex flex-col gap-2 text-ui">
        <Fact label="Next step" value={deal.next_step?.trim() || null} />
        <Fact label="Last contact" value={last ? formatShortDate(last, today) : 'None on record'} />
        <Fact
          label={overview ? firstUpper(overview.label) : 'Deal overview'}
          value={overview?.value.trim() || null}
        />
      </dl>
      {href ? (
        <Button asChild variant="outline" size="sm" className="w-fit touch:h-11">
          <a href={href} target="_blank" rel="noopener noreferrer nofollow">
            {OPEN_IN_HUBSPOT}
            <ArrowUpRight aria-hidden="true" />
            <span className="sr-only"> {NEW_TAB}</span>
          </a>
        </Button>
      ) : null}
    </Part>
  )
}

export function SidePanel({ deal, today }: { deal: DealOut; today: string }) {
  return (
    <aside aria-label="About the deal" className="min-w-0 lg:self-start">
      <Card className="gap-0 divide-y py-0">
        <Risks checks={deal.checks} />
        <People deal={deal} today={today} />
        <InHubSpot deal={deal} today={today} />
      </Card>
    </aside>
  )
}
