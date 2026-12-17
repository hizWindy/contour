/**
 * A project's panel (PLAN-V38 T2-3, choice 16), at `?project=<id>`: at the side on a laptop and a
 * tablet (576px), beside the list, and from the bottom on a phone (the shared `PanelFrame`).
 *
 * - **Its top:** the group and the section with its colour mark, the company, the project and its
 *   place, the "Talk about it first" reasons (with AI's question when there is one) and four facts:
 *   the value, the rating, Strategy by (Location on Client relations, as the prototype has it) and
 *   Contract by.
 * - **Edit** for the Run tick, and for a rep on their own project (`edit.tsx`).
 * - **Two tabs.** Status: the update, the next action, what changed since the last meeting, the
 *   news that matters (T6-4, only when there is some), the description and the reps, where each
 *   fact is from and its history. Win plan: AI's win plan, or why there is none, then the handover
 *   note on a project in Client relations (`win-plan.tsx`, T6-1 and T6-2). All written ahead: the
 *   panel never asks AI.
 * - **Its foot:** "Open the deal page" (with the Deals tick) and "Open in HubSpot" (not for someone
 *   with no HubSpot user).
 * - **Every state:** what the list already has at once, the rest as a still skeleton after 200ms, a
 *   project that went off the list in plain words, and a failed read with Try again.
 */
import { ExternalLink } from 'lucide-react'
import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { toApiProblem } from '@/api/client'
import {
  useProjectPanel,
  type StrategyCard,
  type StrategyProject,
  type StrategyProjectPanel,
  type StrategyProjects,
  type StrategySectionKey,
} from '@/api/hooks/strategy-projects'
import { useCan } from '@/auth/can'
import { useOpensHubSpot } from '@/auth/hubspot-user'
import { AiMadeMark } from '@/components/ai-working/ai-made'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { TabIndicator } from '@/components/motion/tab-indicator'
import { Money } from '@/components/money'
import { PanelFrame } from '@/components/panel-frame'
import { dealPageHref } from '@/components/next-step/steps'
import { Pending, SkeletonLines } from '@/components/skeletons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatShortDate } from '@/lib/format'
import { centsOrNull } from '@/lib/money'
import { safeHref } from '@/lib/safe-href'
import { ICONS, MARK_ICONS, NewsList, SECTION_TONES, SectionMark } from '../kit'
import {
  dueWords,
  firstName,
  IN_THE_NEWS,
  listChangeWords,
  noChangesSince,
  SINCE_LAST_MEETING,
} from '../kit/words'
import { UPDATES_PATH } from '../names'
import { EditProject } from './edit'
import { canEditHere } from './edit-body'
import { Part } from './panel-part'
import {
  ABOUT,
  CHANGED_LINE,
  CHANGED_TITLE,
  CHECK_DRAFT,
  CONTRACT_BY,
  EDIT,
  EDIT_LABEL,
  FACTS,
  GROUP_NAMES,
  HISTORY,
  historyMeta,
  historyWords,
  LOCATION,
  NEW_TAB,
  NEXT_ACTION,
  NO_DESCRIPTION,
  NO_NEXT_ACTION,
  NO_UPDATE_YET,
  NOT_IN_COPY,
  NOT_SET,
  OPEN_DEAL_PAGE,
  OPEN_IN_HUBSPOT,
  PANEL_FAILED,
  PANEL_LOADING,
  PROJECT_GONE,
  PROJECT_GONE_LINE,
  RATING,
  ratingWords,
  repsWords,
  STATUS,
  STATUS_UPDATE,
  STRATEGY_BY,
  TALK_ABOUT_IT_FIRST,
  updatedOn,
  VALUE,
  WHERE_FROM,
  WIN_PLAN,
} from './panel-words'
import { WinPlanTab } from './win-plan'
import { askWords, NO_MEETING_YET } from './words'

/** Talk about it first: code's reasons, with where each is from, and AI's question. */
function TalkFirst({ card }: { card: StrategyCard }) {
  return (
    <section
      aria-label={TALK_ABOUT_IT_FIRST}
      data-slot="talk-about-it-first"
      className="flex flex-col gap-2 rounded-lg border border-review bg-review-soft p-3 text-review-ink"
    >
      <p className="flex items-center gap-1.5 text-caption font-semibold">
        <ICONS.talkFirst aria-hidden="true" className="size-4 shrink-0" />
        {TALK_ABOUT_IT_FIRST}
      </p>
      <ul className="flex flex-col gap-1.5">
        {card.reasons.map((reason) => (
          <li key={`${reason.kind}-${reason.words}`} className="flex flex-col gap-0.5">
            <span className="text-ui text-pretty text-foreground">{reason.words}</span>
            <span className="text-caption text-pretty text-muted-foreground">{reason.source}</span>
          </li>
        ))}
      </ul>
      {card.question && card.ask ? (
        <div className="flex flex-col gap-1 border-t border-review/40 pt-2">
          <p className="text-ui font-semibold text-pretty text-foreground">
            {askWords(card.ask.name, card.question)}
          </p>
          <AiMadeMark use />
        </div>
      ) : null}
    </section>
  )
}

/** The four facts, two across. */
function Facts({ project, today }: { project: StrategyProject; today: string }) {
  const value = centsOrNull(project.amount_cents)
  const third =
    project.group === 'bd'
      ? {
          label: STRATEGY_BY,
          value: project.strategy_on ? formatShortDate(project.strategy_on, today) : NOT_SET,
        }
      : { label: LOCATION, value: project.location ?? NOT_SET }
  return (
    <dl aria-label={FACTS} className="grid grid-cols-2 gap-x-4 gap-y-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-caption text-muted-foreground">{VALUE}</dt>
        <dd className="text-body font-semibold">
          {value === null ? (
            <span className="text-muted-foreground">{NOT_SET}</span>
          ) : (
            <Money value={value} currency="AUD" compact decimals={0} />
          )}
        </dd>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-caption text-muted-foreground">{RATING}</dt>
        <dd className="text-body font-semibold tabular-nums">{ratingWords(project.rating)}</dd>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-caption text-muted-foreground">{third.label}</dt>
        <dd className="text-body font-semibold break-words">{third.value}</dd>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-caption text-muted-foreground">{CONTRACT_BY}</dt>
        <dd className="text-body font-semibold">
          {project.close_on ? formatShortDate(project.close_on, today) : NOT_SET}
        </dd>
      </div>
    </dl>
  )
}

/** The Status tab. */
function StatusTab({
  panel,
  sections,
  today,
}: {
  panel: StrategyProjectPanel
  sections: Partial<Record<StrategySectionKey, string>>
  today: string
}) {
  const project = panel.project
  const next = project.next_action
  return (
    <div className="flex flex-col gap-5 pt-2">
      <Part title={STATUS_UPDATE}>
        <p
          className={
            project.status ? 'text-ui text-pretty break-words' : 'text-ui text-muted-foreground'
          }
        >
          {project.status ?? NO_UPDATE_YET}
        </p>
        {project.status_on ? (
          <p className="text-caption text-muted-foreground">
            {updatedOn(project.status_on, today)}
          </p>
        ) : null}
        {project.my_draft ? (
          <Link
            to={UPDATES_PATH}
            className="inline-flex items-center gap-1.5 self-start rounded-sm text-ui font-semibold text-link underline-offset-4 hover:underline touch:min-h-11"
          >
            <ICONS.statusUpdates aria-hidden="true" className="size-4 shrink-0" />
            {CHECK_DRAFT}
          </Link>
        ) : null}
      </Part>

      <Part title={NEXT_ACTION}>
        {next ? (
          <>
            <p className="text-ui text-pretty break-words">{next.what}</p>
            {next.late ? (
              // A late action as the row marks it: its icon and its words, never colour alone.
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Badge
                  variant="destructive"
                  className="h-auto min-h-6 max-w-full justify-start py-0.5 text-left whitespace-normal"
                >
                  <MARK_ICONS.datePassed aria-hidden="true" />
                  {dueWords(next.due_on, null, true, today)}
                </Badge>
                {next.owner ? (
                  <span className="text-caption text-muted-foreground">
                    {firstName(next.owner.name)}
                  </span>
                ) : null}
              </p>
            ) : next.due_on || next.owner ? (
              <p className="text-caption text-muted-foreground">
                {dueWords(next.due_on, next.owner?.name ?? null, false, today)}
              </p>
            ) : null}
          </>
        ) : (
          <p className="text-ui text-muted-foreground">{NO_NEXT_ACTION}</p>
        )}
      </Part>

      <Part title={SINCE_LAST_MEETING}>
        {panel.since_on === null ? (
          <p className="text-ui text-muted-foreground">{NO_MEETING_YET}</p>
        ) : project.changes.length === 0 ? (
          <p className="text-ui text-muted-foreground">{noChangesSince(panel.since_on, today)}</p>
        ) : (
          <ul className="flex list-disc flex-col gap-1 pl-5 text-ui marker:text-muted-foreground">
            {project.changes.map((change) => (
              <li key={`${change.kind}-${String(change.to_cents)}-${String(change.to_on)}`}>
                {listChangeWords(change, panel.since_on, sections, today)}
              </li>
            ))}
          </ul>
        )}
      </Part>

      {panel.news && panel.news.items.length > 0 ? (
        // The grid's "In the news" mark points here: the same icon and words.
        <Part title={IN_THE_NEWS} icon={ICONS.inTheNews}>
          <NewsList items={panel.news.items} today={today} full />
          {panel.news.ai_written ? <AiMadeMark use /> : null}
        </Part>
      ) : null}

      <Part title={ABOUT}>
        <p
          className={
            panel.description ? 'text-ui text-pretty break-words' : 'text-ui text-muted-foreground'
          }
        >
          {panel.description ?? NO_DESCRIPTION}
        </p>
        <p className="text-caption text-muted-foreground">
          {repsWords(project.bd_rep?.name ?? null, project.cr_rep?.name ?? null)}
        </p>
      </Part>

      {panel.sources.length > 0 ? (
        <Part title={WHERE_FROM}>
          <ul className="flex flex-col gap-1 text-caption text-muted-foreground">
            {panel.sources.map((source) => (
              <li key={source.fact}>{source.words}</li>
            ))}
          </ul>
        </Part>
      ) : null}

      {panel.history.length > 0 ? (
        <Part title={HISTORY}>
          <ol className="flex flex-col gap-2">
            {panel.history.map((entry) => (
              <li key={`${entry.at}-${entry.field}`} className="flex flex-col gap-0.5">
                <span className="text-ui text-pretty">{historyWords(entry)}</span>
                <span className="text-caption text-muted-foreground">
                  {historyMeta(entry, today)}
                </span>
              </li>
            ))}
          </ol>
        </Part>
      ) : null}
    </div>
  )
}

type PanelTab = 'status' | 'win-plan'

interface BodyProps {
  panel: StrategyProjectPanel
  sections: Partial<Record<StrategySectionKey, string>>
  today: string
  canRun: boolean
  onTakenOff: () => void
  /** Reads the panel again (the win plan's Try again). */
  onRetry: () => void
}

function Body({ panel, sections, today, canRun, onTakenOff, onRetry }: BodyProps) {
  const [tab, setTab] = useState<PanelTab>('status')
  const [editing, setEditing] = useState(false)
  const [changed, setChanged] = useState(false)
  // The form went (saved, cancelled or Esc): the focus goes back to Edit, not to the page's top.
  const backToEdit = useRef(false)
  const project = panel.project
  const editable = project.can_change && canEditHere(panel.sources)
  const card = panel.card
  return (
    <div className="flex flex-col gap-5">
      {!project.in_copy ? (
        <p className="text-ui text-pretty text-muted-foreground">{NOT_IN_COPY}</p>
      ) : null}
      {card && card.reasons.length > 0 ? <TalkFirst card={card} /> : null}

      {changed ? (
        <div role="alert" className="flex flex-col gap-0.5 rounded-lg border bg-muted/40 p-3">
          <p className="text-ui font-semibold">{CHANGED_TITLE}</p>
          <p className="text-ui text-pretty text-muted-foreground">{CHANGED_LINE}</p>
        </div>
      ) : null}

      {editing ? (
        <EditProject
          // Read again after someone else's change: the form starts from what is there now.
          key={project.version}
          project={project}
          sources={panel.sources}
          canRun={canRun}
          onDone={() => {
            backToEdit.current = true
            setEditing(false)
          }}
          onConflict={() => {
            setChanged(true)
          }}
          onTakenOff={onTakenOff}
        />
      ) : (
        <div className="flex flex-col gap-3">
          <Facts project={project} today={today} />
          {editable ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="self-start touch:h-11"
              aria-label={EDIT_LABEL}
              data-edit-project=""
              ref={(button) => {
                if (button && backToEdit.current) {
                  backToEdit.current = false
                  button.focus()
                }
              }}
              onClick={() => {
                setChanged(false)
                setEditing(true)
              }}
            >
              <ICONS.edit aria-hidden="true" />
              {EDIT}
            </Button>
          ) : null}
        </div>
      )}

      <Tabs
        value={tab}
        onValueChange={(value) => {
          setTab(value === 'win-plan' ? 'win-plan' : 'status')
        }}
      >
        <TabsList className="w-full justify-start">
          <TabsTrigger
            value="status"
            className="flex-none touch:min-h-11 focus-visible:outline-offset-[-2px]"
          >
            {STATUS}
            <TabIndicator group="project-panel" active={tab === 'status'} />
          </TabsTrigger>
          <TabsTrigger
            value="win-plan"
            className="flex-none touch:min-h-11 focus-visible:outline-offset-[-2px]"
          >
            <ICONS.winPlan aria-hidden="true" />
            {WIN_PLAN}
            <TabIndicator group="project-panel" active={tab === 'win-plan'} />
          </TabsTrigger>
        </TabsList>
        <TabsContent value="status" className="min-w-0">
          <StatusTab panel={panel} sections={sections} today={today} />
        </TabsContent>
        <TabsContent value="win-plan" className="min-w-0">
          <WinPlanTab
            projectId={project.id}
            plan={panel.win_plan}
            handover={panel.handover}
            onRetry={onRetry}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** The foot's two ways out: the deal's page here, and the deal in HubSpot. */
function Foot({ project }: { project: StrategyProject }) {
  const deals = useCan('companies.deals')
  const opensHubSpot = useOpensHubSpot()
  const hubspot = safeHref(project.hubspot_url)
  const company = project.company_name ?? project.deal_name
  const showDeal = deals && project.in_copy
  const showHubSpot = opensHubSpot && hubspot !== null
  if (!showDeal && !showHubSpot) return null
  return (
    <div className="flex flex-wrap gap-2">
      {showDeal ? (
        <Button asChild variant="outline" className="touch:h-11">
          <Link to={dealPageHref(project.hubspot_deal_id)}>{OPEN_DEAL_PAGE}</Link>
        </Button>
      ) : null}
      {showHubSpot ? (
        <Button asChild variant="outline" className="touch:h-11">
          <a href={hubspot} target="_blank" rel="noopener noreferrer nofollow">
            <ExternalLink aria-hidden="true" />
            {OPEN_IN_HUBSPOT}
            <span className="sr-only">
              : {company} {NEW_TAB}
            </span>
          </a>
        </Button>
      ) : null}
    </div>
  )
}

export interface ProjectPanelProps {
  /** The open project's id, from the address. */
  projectId: string | null
  /** Its row from the list, shown at once while the panel's own read comes. */
  start: StrategyProject | null
  list: StrategyProjects | undefined
  canRun: boolean
  onClose: () => void
  /** Taken off the list: the panel closes, and its row goes once the list comes again. */
  onTakenOff?: () => void
  /** Where the focus goes as it closes: the project's row. */
  returnFocus: () => HTMLElement | null
}

export function ProjectPanel({
  projectId,
  start,
  list,
  canRun,
  onClose,
  onTakenOff = onClose,
  returnFocus,
}: ProjectPanelProps) {
  const read = useProjectPanel(projectId)
  const open = projectId !== null
  const panel = open ? read.data : undefined
  const project = panel?.project ?? (open ? start : null)
  const gone = read.error ? toApiProblem(read.error).code === 'project_not_found' : false
  const today = list?.today ?? ''
  const sections: Partial<Record<StrategySectionKey, string>> = Object.fromEntries(
    (list?.groups ?? []).flatMap((group) =>
      group.sections.map((section) => [section.key, section.name] as const),
    ),
  )

  const title = project ? (project.company_name ?? project.deal_name) : ''
  const where = project
    ? [project.company_name ? project.deal_name : null, project.location]
        .filter(Boolean)
        .join(' · ')
    : ''
  const eyebrow = project ? (
    <p className="flex items-center gap-2 text-caption text-muted-foreground">
      <SectionMark tone={SECTION_TONES[project.section]} />
      <span className="min-w-0 text-pretty">
        {GROUP_NAMES[project.group]} · {panel?.section_name ?? sections[project.section] ?? ''}
      </span>
    </p>
  ) : null

  const body = !open ? null : panel ? (
    <Body
      // Another project starts afresh: its form shut, its tab back on Status.
      key={panel.project.id}
      panel={panel}
      sections={sections}
      today={today}
      canRun={canRun}
      onTakenOff={onTakenOff}
      onRetry={() => void read.refetch()}
    />
  ) : gone ? (
    <EmptyState title={PROJECT_GONE} description={PROJECT_GONE_LINE} headingLevel={3} />
  ) : read.error ? (
    <ErrorState error={read.error} context={PANEL_FAILED} onRetry={() => void read.refetch()} />
  ) : (
    <Pending label={PANEL_LOADING}>
      <SkeletonLines count={6} />
    </Pending>
  )

  return (
    <PanelFrame
      open={open}
      onClose={onClose}
      title={title}
      description={where || undefined}
      eyebrow={eyebrow}
      returnFocus={returnFocus}
      foot={panel ? <Foot project={panel.project} /> : null}
      beside
      slot="project-panel"
      // A wider gap under its group, over the title; on a phone its parts stack 16px apart.
      headClassName="gap-1.5"
      sheetClassName="flex flex-col gap-4 pt-1"
    >
      {body}
    </PanelFrame>
  )
}
