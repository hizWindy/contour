/**
 * The Who to call tab (PLAN-V34 T4-4, choice 26), which the strip's "4 people to call →" opens:
 *
 * - Who to call: the role to ask for and the likely roles, then the people to call, the one to
 *   talk to first at the top (`peopleToCall`: the people public pages name and the senior people
 *   Signal Hire has, each with where they were found), who runs their tender (T6-3), and the
 *   fitout firms it used before.
 * - What to say: the Contour angle, the suggested opener, the talking points, the questions to ask
 *   (Why now's) and the summary, marked "Written by AI. Check it before you use it."
 *
 * Every text came from a web page or from Claude, so all of it is plain text, and every link goes
 * through `SourceLink`. Signal Hire's people are a name and a job title, never contact details.
 */
import type { ReactNode } from 'react'
import type { LeadDetail } from '@/api/types'
import { AiMadeMark } from '@/components/ai-working'
import { SourceLink } from '@/components/source-link'
import { FactCaption, SourceFlags } from './fact-table'
import { Section, ShowFirst, TabColumns } from './parts'
import { NOT_KNOWN_YET } from './top-words'
import { peopleToCall, type PersonToCall } from './words'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="contents">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  )
}

function Person({ person, first }: { person: PersonToCall; first: boolean }) {
  return (
    <span className="flex flex-col gap-0.5">
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className={first ? 'font-semibold' : undefined}>
          {person.title ? `${person.name}, ${person.title}` : person.name}
        </span>
        {first ? <span className="text-caption text-muted-foreground">Talk to first</span> : null}
      </span>
      <span className="flex flex-wrap items-center gap-x-2 text-caption text-muted-foreground">
        {person.page ? <SourceLink href={person.page.url} /> : null}
        {person.page?.date ? <span>{person.page.date}</span> : null}
        {person.signalhire ? <span>Signal Hire</span> : null}
      </span>
    </span>
  )
}

/**
 * Who runs their tender (PLAN-V34 T6-3, choice 40): their property agent, tenant advisor or project
 * manager, as the firm and its role, never a person at the firm. A card researched before the
 * question was asked has none.
 */
function TenderFirm({ lead }: { lead: LeadDetail }) {
  const firm = lead.facts.tender_firm
  if (!firm) {
    return null
  }
  return (
    <div className="flex flex-col gap-0.5">
      <p className="font-semibold">Who runs their tender</p>
      {firm.value ? (
        <>
          <p>{firm.value}</p>
          <FactCaption fact={firm} />
        </>
      ) : (
        <p className="text-muted-foreground">{NOT_KNOWN_YET}</p>
      )}
    </div>
  )
}

function WhoToCall({ lead }: { lead: LeadDetail }) {
  const people = peopleToCall(lead)
  return (
    <Section title="Who to call">
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5">
        <Row label="Role to ask for">{lead.contact_role ?? 'Not known yet'}</Row>
        {lead.contact_roles.length > 0 ? (
          <Row label="Likely roles">{lead.contact_roles.join(', ')}</Row>
        ) : null}
      </dl>
      <SourceFlags lead={lead} facts={['decision_makers']} />
      {people.length === 0 ? (
        <p className="text-muted-foreground">
          No one is named on a public page or in Signal Hire yet.
          {lead.contact_role ? ' Ask for the role above.' : ''}
        </p>
      ) : (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">People to call</p>
          <ShowFirst
            items={people}
            label="People to call"
            limit={5}
            className="gap-2"
            keyOf={(person) => person.name}
            render={(person, index) => <Person person={person} first={index === 0} />}
          />
          <p className="text-caption text-muted-foreground">
            From public pages and Signal Hire. People change jobs, so check before you call.
          </p>
        </div>
      )}
      <TenderFirm lead={lead} />
      {lead.facts.fitout_contractors.length > 0 ? (
        <p className="text-muted-foreground">
          Past fitout firms: {lead.facts.fitout_contractors.join(', ')}
        </p>
      ) : null}
    </Section>
  )
}

function WhatToSay({ lead }: { lead: LeadDetail }) {
  const ask = lead.why_now?.ask ?? []
  return (
    <Section title="What to say">
      <AiMadeMark use />
      {lead.contour_angle ? (
        <p className="max-w-prose text-body">
          <span className="font-semibold">Contour angle: </span>
          {lead.contour_angle}
        </p>
      ) : null}
      {lead.opening_line ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Suggested opener</p>
          <p className="max-w-prose font-serif">&ldquo;{lead.opening_line}&rdquo;</p>
        </div>
      ) : null}
      {lead.facts.talking_points.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Talking points</p>
          <ul className="list-disc pl-5">
            {lead.facts.talking_points.map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {ask.length > 0 ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Questions to ask</p>
          <ul className="flex flex-col gap-1">
            {/* Plain type: the serif voice is for quotes from sources (engine/DESIGN.md) */}
            {ask.map((question) => (
              <li key={question}>&ldquo;{question}&rdquo;</li>
            ))}
          </ul>
        </div>
      ) : null}
      {lead.summary ? (
        <div className="flex flex-col gap-1">
          <p className="font-semibold">Summary</p>
          <p className="max-w-prose text-body">{lead.summary}</p>
        </div>
      ) : null}
    </Section>
  )
}

export function WhoToCallTab({ lead }: { lead: LeadDetail }) {
  return <TabColumns first={<WhoToCall lead={lead} />} second={<WhatToSay lead={lead} />} />
}
