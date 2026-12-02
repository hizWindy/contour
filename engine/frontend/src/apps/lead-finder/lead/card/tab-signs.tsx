/**
 * The Signs tab: every sign of an office change that counts, strongest first, each with what
 * happened, its date, how sure it is, its points and its page. The first three show at once. A sign
 * only the search found says "From the search, not checked by the research" (PLAN-V21 T1-8).
 *
 * Then "In its favour": the rules' boosters the company has, like "can pay" from a recent capital
 * raise (PLAN-V30 T2-4, from Core Signal's funding rounds), each with what was found, the rules'
 * own words for it and its source. A sign or a booster from Core Signal names it as its source:
 * it has no page for each company (`SourceLink`).
 */
import { useRules } from '@/api/hooks'
import type { LeadDetail } from '@/api/types'
import { SourceLink } from '@/components/source-link'
import { Badge } from '@/components/ui/badge'
import { humanise } from '@/lib/format'
import { FromSearchMark, Section, ShowFirst } from './parts'
import { LABEL_WORDS } from './words'

/** The Profile's timing advice. The tool can't see when a consultant is appointed. */
function ConsultantNote() {
  const rules = useRules()
  const months = rules.data?.criteria.triggers.consultant_window_months
  if (!months) {
    return null
  }
  return (
    <p className="text-caption text-muted-foreground">
      Best timing is before a consultant is appointed. That is usually within {months} months of the
      project, and the tool can&apos;t see it.
    </p>
  )
}

/** What else counts in the company's favour: the rules' boosters it has. Nothing with none. */
function Boosters({ lead }: { lead: LeadDetail }) {
  const rules = useRules()
  const boosters = lead.facts.boosters
  if (boosters.length === 0) {
    return null
  }
  // The rules' words name each booster; until they are in, its plain name ("Can pay").
  const labels = new Map(
    (rules.data?.criteria.boosters ?? []).map((item) => [item.id, item.label] as const),
  )
  return (
    <div className="flex flex-col gap-2 border-t pt-3">
      <p className="font-semibold">In its favour</p>
      <ul aria-label="In its favour" className="flex flex-col gap-3">
        {boosters.map((booster, index) => (
          <li key={`${booster.id}-${String(index)}`} className="flex flex-col gap-1">
            <p className="max-w-prose text-pretty">{booster.evidence}</p>
            <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
              <span>{labels.get(booster.id) ?? humanise(booster.id)}</span>
              <SourceLink href={booster.source_url} />
            </p>
          </li>
        ))}
      </ul>
    </div>
  )
}

export function SignsTab({ lead }: { lead: LeadDetail }) {
  // Strongest first. Equal points keep the order the research gave.
  const signs = [...lead.triggers].sort((a, b) => b.points - a.points)
  return (
    <Section title="Signs of an office change">
      {signs.length === 0 ? (
        <p className="text-muted-foreground">No sign that counts was found.</p>
      ) : (
        <ShowFirst
          items={signs}
          label="Signs of an office change"
          keyOf={({ trigger }, index) => `${trigger.id}-${String(index)}`}
          render={({ trigger, points, from_search: fromSearch }) => (
            <div className="flex flex-col gap-1">
              <p>{trigger.what_happened}</p>
              <p className="flex flex-wrap items-center gap-2 text-caption text-muted-foreground">
                {trigger.date ? <span>{trigger.date}</span> : <span>Date not known</span>}
                <Badge variant="outline">{LABEL_WORDS[trigger.label] ?? trigger.label}</Badge>
                <span>{points} points</span>
                <SourceLink href={trigger.source_url} />
                {fromSearch ? <FromSearchMark /> : null}
              </p>
            </div>
          )}
        />
      )}
      <Boosters lead={lead} />
      <ConsultantNote />
    </Section>
  )
}
