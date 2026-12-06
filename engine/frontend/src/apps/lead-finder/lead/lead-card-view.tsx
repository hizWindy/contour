/**
 * One lead's card (PLAN-V6 F2; Option 3 since PLAN-V34 Part 4). The lead page shows it, and the
 * Results page shows the same card in its side panel.
 *
 * - At the top, the warnings when they apply (card/warnings.tsx), the strip of five key numbers
 *   (card/strip.tsx) and the actions (card/actions.tsx). The name, the badges and the day it was
 *   found are in the page's header (card/header.tsx), or the side panel's.
 * - Under it, the details in six tabs, a file each in card/ (choice 26): Why call now, Who to
 *   call, Size and office, Score and checks, Facts, and HubSpot and research. Each fact is said
 *   once, in its tab; the strip repeats only its five numbers (choice 27). ARIA tabs: the arrow
 *   keys move between them, and a sliding underline marks the open one.
 * - The page that shows the card keeps the open tab (`tab` and `onTabChange`): the lead page in
 *   its address (`?tab=who`, choice 28), the side panel while it moves from lead to lead, so a
 *   person can compare the same tab across leads. Without them, the card keeps its own.
 * - The strip's "4 people to call →" opens Who to call, and brings its tab into view. A part inside
 *   a tab opens another the same way (`useOpenTab`), like Size and office's "Look-alikes →". The
 *   page moves only when the tab names are out of view (below, on a phone or in the side panel),
 *   so a laptop's strip stays put; and the row of names slides sideways to show the open one.
 * - After a Delete, the page that shows the card takes it away (`onDeleted`): the lead page goes
 *   back, and the side panel closes (PLAN-V34 choice 9).
 *
 * Every text came from a web page or from Claude, so all of it is rendered as plain text, and every
 * link goes through `SourceLink` (http and https only, opens in a new tab, shows the host).
 */
import { useRef, useState, type ComponentType } from 'react'
import type { LeadDetail } from '@/api/types'
import { TabIndicator } from '@/components/motion/tab-indicator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Actions } from './card/actions'
import { Strip } from './card/strip'
import { FactsTab } from './card/tab-facts'
import { HubSpotTab } from './card/tab-hubspot'
import { ScoreTab } from './card/tab-score'
import { SizeTab } from './card/tab-size'
import { WhyCallNowTab } from './card/tab-why'
import { WhoToCallTab } from './card/tab-who'
import { CARD_TABS, cardTab, FIRST_TAB, OpenTab, type CardTabId } from './card/tabs'
import { Warnings } from './card/warnings'

/** Whether all of the tab names are on screen, under the top bar (their `scroll-mt-20`). */
function inView(element: HTMLElement): boolean {
  const box = element.getBoundingClientRect()
  const under = Number.parseFloat(getComputedStyle(element).scrollMarginTop) || 0
  return box.top >= under && box.bottom <= window.innerHeight
}

const BODIES: Record<CardTabId, ComponentType<{ lead: LeadDetail }>> = {
  why: WhyCallNowTab,
  who: WhoToCallTab,
  size: SizeTab,
  score: ScoreTab,
  facts: FactsTab,
  hubspot: HubSpotTab,
}

export interface LeadCardViewProps {
  lead: LeadDetail
  /** The open tab, when the page around the card keeps it. */
  tab?: CardTabId
  onTabChange?: (tab: CardTabId) => void
  /** After the lead is deleted (the toast has its Undo). */
  onDeleted?: () => void
}

export function LeadCardView({ lead, tab, onTabChange, onDeleted }: LeadCardViewProps) {
  // The card shows a tab change at once. The page's address follows a moment later (a router
  // change is a transition), and a new address, like Back to `?tab=who`, opens its tab.
  const [open, setOpen] = useState<CardTabId>(tab ?? FIRST_TAB)
  const [given, setGiven] = useState(tab)
  if (tab !== given) {
    setGiven(tab)
    if (tab !== undefined) {
      setOpen(tab)
    }
  }
  const list = useRef<HTMLDivElement>(null)
  const triggers = useRef<Partial<Record<CardTabId, HTMLButtonElement | null>>>({})
  const change = (next: CardTabId): void => {
    setOpen(next)
    onTabChange?.(next)
  }
  /** Opens a tab from a link on the card, like the strip's "4 people to call →". */
  const openTab = (next: CardTabId): void => {
    change(next)
    // The tabs may be out of view, below on a phone or in the side panel: then bring them up.
    // The keyboard goes to the tab that opened, and its row slides sideways to show it.
    if (list.current && !inView(list.current)) {
      list.current.scrollIntoView({ block: 'start' })
    }
    const trigger = triggers.current[next]
    trigger?.focus({ preventScroll: true })
    trigger?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  return (
    <OpenTab value={openTab}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-4">
          <Warnings lead={lead} />
          <Strip
            lead={lead}
            onOpenWho={() => {
              openTab('who')
            }}
          />
          <Actions lead={lead} onDeleted={onDeleted} />
        </div>
        <Tabs
          value={open}
          onValueChange={(next) => {
            change(cardTab(next))
          }}
          className="flex-col gap-4"
        >
          {/* One row that scrolls sideways when the screen is too narrow, never two rows. */}
          <TabsList
            ref={list}
            aria-label="Lead details"
            className="w-full scroll-mt-20 justify-start overflow-x-auto overflow-y-hidden [scrollbar-width:none] touch:h-11 [&::-webkit-scrollbar]:hidden"
          >
            {CARD_TABS.map((item) => (
              <TabsTrigger
                key={item.id}
                ref={(element) => {
                  triggers.current[item.id] = element
                }}
                value={item.id}
                className="flex-none touch:min-h-11 focus-visible:outline-offset-[-2px]"
              >
                {item.label}
                <TabIndicator group="lead-card-tabs" active={open === item.id} />
              </TabsTrigger>
            ))}
          </TabsList>
          {CARD_TABS.map(({ id }) => {
            const Body = BODIES[id]
            return (
              <TabsContent key={id} value={id} className="min-w-0">
                <Body lead={lead} />
              </TabsContent>
            )
          })}
        </Tabs>
      </div>
    </OpenTab>
  )
}
