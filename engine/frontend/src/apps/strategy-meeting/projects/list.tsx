/**
 * The list (PLAN-V38 choice 16): two tabs, Business development and Client relations, each with
 * its subtotal and count; beside them Everyone or Mine, a search ("Search projects, places or
 * people") and, for the Run tick, "Add to Key projects" (PLAN-V40 choice 38); then the tab's
 * sections, each with its colour mark, count and total, and its projects in the kit's rows (a card
 * on a phone, two lines on a tablet, seven columns on a laptop).
 *
 * - **A filter says what it hides:** "Showing 6 of 18 projects. The totals count only these.",
 *   with "Show all". The tabs and the sections count and add up only what shows, and each total
 *   rolls to its new value (choice 36).
 * - **The search** waits 250ms after the last key (DESIGN.md "Speed"), then filters here: the
 *   rows carry every word it looks in. Search, Mine and "Show only these" open every folded
 *   section again (the page does it).
 * - **No foot:** "Add to Key projects" is in the toolbar, and "Export to Excel" in the page's
 *   header (`header.tsx`), where they are seen at once (PLAN-V40 "Decided in chat" 10).
 *
 * Presentational over the page's state: the page keeps the filters, the tab and what is folded.
 */
import { Plus, Search } from 'lucide-react'
import { useEffect, useEffectEvent, useMemo, useRef, useState, type Ref } from 'react'
import type {
  StrategyGroupKey,
  StrategyProjects,
  StrategySectionKey,
} from '@/api/hooks/strategy-projects'
import { TabIndicator } from '@/components/motion/tab-indicator'
import { Segmented } from '@/components/motion/segmented'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDebounced } from '@/hooks/useDebounced'
import { centsToDecimal } from '@/lib/money'
import { ProjectList, ProjectRow, ProjectSection, RollingMoney, SECTION_TONES } from '../kit'
import { isFiltered, rowOf, shownGroups, type Filters, type Who } from './model'
import {
  ADD_TO_KEY_PROJECTS,
  EVERYONE,
  filterLine,
  GROUPS_LABEL,
  MINE,
  MINE_NO_HUBSPOT,
  NONE_IN_SECTION,
  NONE_MATCH,
  SEARCH_LABEL,
  SEARCH_PLACEHOLDER,
  SHOW_ALL,
  shownWords,
  WHOSE,
} from './words'

/** Longest search kept: more says nothing new. */
const MAX_WORDS = 120

function SearchBox({
  value,
  onSettle,
  inputRef,
}: {
  value: string
  onSettle: (value: string) => void
  inputRef?: Ref<HTMLInputElement>
}) {
  const [text, setText] = useState(value)
  const [outside, setOutside] = useState(value)
  // The page cleared the filters ("Show all"): the box shows it.
  if (value !== outside) {
    setOutside(value)
    setText(value)
  }
  const settled = useDebounced(text, 250)
  const settle = useEffectEvent((next: string) => {
    if (next !== value) onSettle(next)
  })
  useEffect(() => {
    settle(settled)
  }, [settled])
  return (
    <div className="relative w-72 max-w-full min-w-0 max-sm:w-full">
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        ref={inputRef}
        type="search"
        aria-label={SEARCH_LABEL}
        placeholder={SEARCH_PLACEHOLDER}
        autoComplete="off"
        className="pl-8 touch:h-11 touch:pl-9 touch:text-body max-sm:text-body"
        value={text}
        maxLength={MAX_WORDS}
        onChange={(event) => {
          setText(event.target.value)
        }}
      />
    </div>
  )
}

export interface KeyProjectListProps {
  list: StrategyProjects
  tab: StrategyGroupKey
  onTabChange: (tab: StrategyGroupKey) => void
  filters: Filters
  onFiltersChange: (filters: Filters) => void
  /** The sections folded now. */
  folded: ReadonlySet<StrategySectionKey>
  onFold: (section: StrategySectionKey, open: boolean) => void
  /** The project whose panel is open. */
  openId: string | null
  onOpen: (projectId: string) => void
  /** Someone with no HubSpot user: Mine has nothing, and says why. */
  noHubSpotUser: boolean
  /** The Run tick: Add to Key projects. */
  canRun: boolean
  onAdd: () => void
  /** The pointer or the focus is on Add: its code can start to load. */
  onAddNear?: () => void
}

export function KeyProjectList({
  list,
  tab,
  onTabChange,
  filters,
  onFiltersChange,
  folded,
  onFold,
  openId,
  onOpen,
  noHubSpotUser,
  canRun,
  onAdd,
  onAddNear,
}: KeyProjectListProps) {
  const filtered = isFiltered(filters)
  const groups = useMemo(() => shownGroups(list, filters), [list, filters])
  // The kit's rows, made once for each answer from the server.
  const rows = useMemo(
    () =>
      new Map(
        list.groups.flatMap((group) =>
          group.sections.flatMap((section) =>
            section.projects.map((project) => [project.id, rowOf(project)] as const),
          ),
        ),
      ),
    [list],
  )
  const shown = groups.reduce((sum, group) => sum + group.count, 0)
  // "Show all" goes as it is pressed: the focus goes on to the search, not back to the page's top.
  const search = useRef<HTMLInputElement>(null)

  return (
    <section aria-label={GROUPS_LABEL} data-slot="key-project-list" className="flex flex-col gap-4">
      <Tabs
        value={tab}
        onValueChange={(value) => {
          onTabChange(value === 'cr' ? 'cr' : 'bd')
        }}
        className="gap-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-3">
          <TabsList
            aria-label={GROUPS_LABEL}
            className="w-full group-data-horizontal/tabs:h-auto sm:w-auto"
          >
            {groups.map(({ group, count, totalCents }) => (
              <TabsTrigger
                key={group.key}
                value={group.key}
                data-group={group.key}
                className="h-auto flex-1 flex-col items-start gap-0.5 px-3 py-2 text-left touch:min-h-11 focus-visible:outline-offset-[-2px] sm:flex-none"
              >
                <span className="text-ui font-semibold">{group.name}</span>
                <span className="flex flex-wrap items-baseline gap-x-1 text-caption font-normal text-muted-foreground tabular-nums">
                  <RollingMoney value={centsToDecimal(totalCents)} />
                  <span aria-hidden="true">·</span>
                  <span>{shownWords(count, group.count, filtered)}</span>
                </span>
                <TabIndicator group="key-projects-groups" active={tab === group.key} />
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
            <Segmented<Who>
              aria-label={WHOSE}
              options={[
                { value: 'everyone', label: EVERYONE },
                { value: 'mine', label: MINE },
              ]}
              value={filters.who}
              onChange={(who) => {
                onFiltersChange({ ...filters, who })
              }}
              className="max-sm:flex-1 max-sm:[&>button]:flex-1"
            />
            <SearchBox
              inputRef={search}
              value={filters.words}
              onSettle={(words) => {
                onFiltersChange({ ...filters, words })
              }}
            />
            {canRun ? (
              <Button
                type="button"
                variant="outline"
                className="touch:h-11 max-sm:w-full"
                data-slot="add-to-key-projects-button"
                onClick={onAdd}
                onPointerEnter={onAddNear}
                onFocus={onAddNear}
              >
                <Plus aria-hidden="true" />
                {ADD_TO_KEY_PROJECTS}
              </Button>
            ) : null}
          </div>
        </div>

        {filtered ? (
          <div
            role="status"
            data-slot="filter-line"
            className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg bg-selected py-1.5 pr-1.5 pl-4 text-ui text-selected-foreground"
          >
            <span className="min-w-0 flex-1 text-pretty">{filterLine(shown, list.count)}</span>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="touch:h-11"
              onClick={() => {
                onFiltersChange({ who: 'everyone', changed: false, words: '' })
                search.current?.focus()
              }}
            >
              {SHOW_ALL}
            </Button>
          </div>
        ) : null}
        {filters.who === 'mine' && noHubSpotUser ? (
          <p className="text-ui text-pretty text-muted-foreground">{MINE_NO_HUBSPOT}</p>
        ) : null}

        {groups.map(({ group, sections }) => (
          <TabsContent key={group.key} value={group.key} className="flex min-w-0 flex-col gap-5">
            {sections.map(({ section, projects, totalCents }) => (
              <ProjectSection
                key={section.key}
                tone={SECTION_TONES[section.key]}
                title={section.name}
                count={projects.length}
                of={filtered ? section.count : undefined}
                total={centsToDecimal(totalCents)}
                open={!folded.has(section.key)}
                onOpenChange={(open) => {
                  onFold(section.key, open)
                }}
              >
                {projects.length === 0 ? (
                  <p className="rounded-lg border border-dashed px-4 py-3 text-ui text-muted-foreground">
                    {filtered ? NONE_MATCH : NONE_IN_SECTION}
                  </p>
                ) : (
                  <ProjectList group={group.key} label={section.name}>
                    {projects.map((project) => {
                      const row = rows.get(project.id) ?? rowOf(project)
                      return (
                        <ProjectRow
                          key={project.id}
                          row={row}
                          group={group.key}
                          today={list.today}
                          active={project.id === openId}
                          onOpen={onOpen}
                        />
                      )
                    })}
                  </ProjectList>
                )}
              </ProjectSection>
            ))}
          </TabsContent>
        ))}
      </Tabs>
    </section>
  )
}
