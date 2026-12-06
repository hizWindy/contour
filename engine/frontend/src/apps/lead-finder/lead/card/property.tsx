/**
 * The lead card's office and dampener sections for PLAN-V16 (T3-4):
 *
 * - `PropertySection` ("Property record", on Size and office): the current office (address,
 *   building, floor, "at this address since at least 2017", the lease end and who did the last
 *   fitout, with where it came from), the tools' records newest first, each with its tool, date
 *   and page, and one line for each tool, never "none". The office's floor area is in the Office
 *   section's bars above it (PLAN-V34 T4-4), so it is said once.
 * - `DampenersSection` (on Score and checks): each dampener found, with its evidence, date, page
 *   and what could reverse it, then "Not found" for each check that found nothing (Levi's
 *   section 5), and the checks not made.
 *
 * Every text came from a tool's page, the research or the backend, so it is plain text, and every
 * link goes through `SourceLink` (http and https only).
 */
import type { ReactNode } from 'react'
import type { LeadDetail } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { formatDate } from '@/lib/format'
import { Section, ShowFirst } from './parts'
import {
  hasOffice,
  officeAddress,
  officeSource,
  PROPERTY_SOURCE_NAMES,
  RECORD_KIND_WORDS,
  recordDate,
  STRENGTH_WORDS,
  toolLines,
} from './v16-words'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

/** A value with its basis in quieter words: "1,400 m² confirmed". */
function WithBasis({ value, basis }: { value: string; basis: string | null }) {
  return (
    <span>
      {value}
      {basis ? <span className="text-muted-foreground"> {basis}</span> : null}
    </span>
  )
}

function CurrentOffice({ lead }: { lead: LeadDetail }) {
  const office = lead.office
  if (!hasOffice(office)) {
    return <p className="text-muted-foreground">The current office isn&apos;t known yet.</p>
  }
  const address = officeAddress(office)
  const source = officeSource(office)
  return (
    <div className="flex flex-col gap-2">
      <dl
        aria-label="Current office"
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5"
      >
        {address ? <Row label="Address">{address}</Row> : null}
        {office.since_words ? <Row label="How long">{office.since_words}</Row> : null}
        {office.lease_end ? (
          <Row label="Lease ends">
            <WithBasis value={formatDate(office.lease_end)} basis={office.lease_end_basis} />
          </Row>
        ) : null}
        {office.fitout_by ? <Row label="Last fitout by">{office.fitout_by}</Row> : null}
      </dl>
      {source ? <p className="text-caption text-muted-foreground">From {source}.</p> : null}
    </div>
  )
}

/** A dampener's date is a day, a month ("2024-03") or a year: a month or a year is shown as it
 * is, never as a made-up day. */
function dampenerDate(value: string): string {
  if (/^\d{4}$/.test(value)) {
    return value
  }
  const month = /^(\d{4})-(\d{2})$/.exec(value)
  if (month) {
    const names = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ]
    return `${names[Number(month[2]) - 1] ?? month[2]} ${month[1]}`
  }
  return formatDate(value)
}

export function PropertySection({ lead }: { lead: LeadDetail }) {
  const records = lead.property?.records ?? []
  return (
    <Section title="Property record">
      <CurrentOffice lead={lead} />
      {records.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Records, newest first</p>
          <ShowFirst
            items={records}
            label="Property records"
            className="gap-2"
            keyOf={(record, index) => `${record.url} ${String(index)}`}
            render={(record) => {
              const day = recordDate(record)
              return (
                <span className="flex flex-col gap-0.5">
                  <span className="max-w-prose">{record.summary}</span>
                  <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
                    <span>{RECORD_KIND_WORDS[record.kind]}</span>
                    <span>{PROPERTY_SOURCE_NAMES[record.source]}</span>
                    <span>{day ? formatDate(day) : 'Date not known'}</span>
                    <SourceLink href={record.url} />
                  </span>
                </span>
              )
            }}
          />
        </div>
      ) : null}
      <ul aria-label="What each tool found" className="flex flex-col gap-0.5 text-muted-foreground">
        {toolLines(lead).map((tool) => (
          <li key={tool.source}>{tool.line}</li>
        ))}
      </ul>
    </Section>
  )
}

export function DampenersSection({ lead }: { lead: LeadDetail }) {
  const found = lead.dampeners.filter((item) => item.state === 'found')
  const notFound = lead.dampeners.filter((item) => item.state === 'not_found')
  const notChecked = lead.dampeners.filter((item) => item.state === 'not_checked')
  return (
    <Section title="Dampeners">
      {lead.dampeners.length === 0 ? (
        <p className="text-muted-foreground">Not checked for this lead yet.</p>
      ) : null}
      {found.length > 0 ? (
        <ul aria-label="Dampeners found" className="flex flex-col gap-3">
          {found.map((item) => (
            <li key={item.id} className="flex flex-col gap-0.5">
              <span className="font-semibold">{item.label}</span>
              {item.waived ? (
                <span className="text-caption text-muted-foreground">{item.waived}</span>
              ) : item.strength ? (
                <span className="text-caption text-muted-foreground">
                  {STRENGTH_WORDS[item.strength]}
                </span>
              ) : null}
              {item.evidence ? <span className="max-w-prose">{item.evidence}</span> : null}
              <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
                <span>{item.date ? dampenerDate(item.date) : 'Date not known'}</span>
                {item.url ? <SourceLink href={item.url} /> : null}
              </span>
              {item.can_reverse ? (
                <span className="text-caption text-muted-foreground">
                  Could change: {item.can_reverse}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {notFound.length > 0 ? (
        <div className="flex flex-col gap-0.5">
          <p className="font-semibold">Not found</p>
          <ul aria-label="Dampeners not found" className="flex flex-col gap-0.5">
            {notFound.map((item) => (
              <li key={item.id}>{item.label}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {notChecked.length > 0 ? (
        <p className="text-muted-foreground">
          Not checked: {notChecked.map((item) => item.label).join('; ')}.
        </p>
      ) : null}
    </Section>
  )
}
