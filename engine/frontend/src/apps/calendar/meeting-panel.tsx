/**
 * One client meeting's panel (PLAN-V41 T2-2), at `/calendar?meeting=<key>` (`address.ts`): what it
 * is, its one step with what that means, the one button for it, and its facts. Table's rows, the
 * line at the top, an event's "Open" and a pasted link open it. It loads the first time it is
 * opened.
 *
 * - **The step comes first,** in the words Calendar, Table and Board have for it. It changes here
 *   as it changes there: a pre-read that gets ready, a follow-up that is sent.
 * - **A meeting I booked** also has its Brief, Move and Cancel, as its small card on the grid has.
 * - **Every state:** a still shape after 200ms, a meeting that isn't here any more in plain words,
 *   a failed read with Try again, and someone without the Meetings tick, told who to ask.
 * - The link that joins an online meeting goes beside its button (T2-8).
 * - **My thank-you email** (T3-4) sits under the facts once the meeting has its notes. "Log meeting"
 *   here starts one too. With no email, or the helper off, nothing shows.
 */
import { Building2 } from 'lucide-react'
import type { ReactNode } from 'react'
import type { MeetingRangeItem } from '@/api/hooks/meetings'
import type { ThankYouOf } from '@/api/hooks/thank-you'
import { ThankYouEmail } from '@/apps/companies/meetings/thank-you'
import { noAccessWords, useCan, usePlatformAdminName } from '@/auth/can'
import { EmptyState } from '@/components/empty-state'
import { ErrorState } from '@/components/error-state'
import { Pending, SkeletonLines } from '@/components/skeletons'
import type { MeetingKey } from './address'
import { PanelShell } from './booking/panel-shell'
import { asEvent } from './client-meetings'
import { BookedActions } from './event-box'
import { whenWords } from './event-words'
import { NextStep } from './next-step'
import { hasNextStep, isDrafting, useDraftHere } from './use-next-step'
import { useMeetingActions } from './meeting-actions'
import { STEPS } from './steps'
import { useMeetingAt } from './use-meeting'
import {
  CLIENT_MEETING,
  FOLLOW_UP,
  FOLLOW_UP_WORDS,
  LOADING_MEETING,
  MEETING_FAILED,
  MEETING_GONE_TITLE,
  MEETING_GONE_WORDS,
  MEETINGS_PAGE,
  NOT_KNOWN,
  peopleWords,
  PRE_READ,
  preReadWords,
  stepNote,
  WHERE,
  whereWords,
  WHO,
  WHOSE,
  whoseWords,
} from './view-words'

function Fact({ name, children }: { name: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-4">
      <dt className="text-muted-foreground">{name}</dt>
      <dd className="break-words text-foreground">{children}</dd>
    </div>
  )
}

/** From the press on "Draft it" until the server has its pre-read, it is being written already. */
function asDrafting(item: MeetingRangeItem): MeetingRangeItem {
  return { ...item, pre_read: { id: '', status: 'drafting', sent_at: null } }
}

/** What was written about a meeting that was held. */
const HELD: readonly MeetingRangeItem['follow_up'][] = ['notes', 'answered', 'held']

/** The meeting its email is asked for by: my booking, as "How did it go?" asks, else HubSpot's. */
function emailOf(item: MeetingRangeItem): ThankYouOf | null {
  if (!item.mine || !HELD.includes(item.follow_up)) return null
  if (item.booking_id) return { bookingId: item.booking_id }
  return item.meeting_id ? { meetingId: item.meeting_id } : null
}

function Meeting({ item }: { item: MeetingRangeItem }) {
  const actions = useMeetingActions()
  const email = emailOf(item)
  const draftIt = useDraftHere(item)
  const shown = item.pre_read === null && isDrafting(item, draftIt) ? asDrafting(item) : item
  const { icon: Icon, label } = STEPS[item.step]
  return (
    <div className="flex flex-col gap-5 text-ui">
      <p className="font-semibold break-words text-foreground">{item.title}</p>
      <div data-slot="meeting-step" data-step={item.step} className="flex flex-col gap-3">
        <p className="flex items-start gap-2 text-foreground">
          <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 break-words" aria-live="polite">
            <span className="font-semibold">{label}</span>. {stepNote(shown)}
          </span>
        </p>
        {hasNextStep(item, actions) ? (
          <div className="flex flex-wrap gap-2">
            <NextStep item={item} draftIt={draftIt} context={item.company_name ?? item.title} />
          </div>
        ) : null}
      </div>
      <dl className="flex flex-col gap-3 border-t pt-5">
        <Fact name={WHERE}>{whereWords(item) ?? NOT_KNOWN}</Fact>
        <Fact name={WHO}>{peopleWords(item) ?? NOT_KNOWN}</Fact>
        <Fact name={WHOSE}>{whoseWords(item) ?? NOT_KNOWN}</Fact>
        <Fact name={PRE_READ}>{preReadWords(shown)}</Fact>
        <Fact name={FOLLOW_UP}>{FOLLOW_UP_WORDS[item.follow_up]}</Fact>
      </dl>
      {email ? (
        <ThankYouEmail
          of={email}
          companyName={item.company_name}
          level={3}
          className="border-t pt-5"
        />
      ) : null}
      <BookedActions event={asEvent(item)} />
    </div>
  )
}

export interface MeetingPanelProps {
  /** The meeting to show. Null: closed. */
  meeting: MeetingKey | null
  /** Its day, when the address says it. */
  on: string | null
  zone: string
  known: (key: string) => MeetingRangeItem | undefined
  onClose: () => void
  returnFocus?: () => HTMLElement | null
}

export default function MeetingPanel({
  meeting,
  on,
  zone,
  known,
  onClose,
  returnFocus,
}: MeetingPanelProps) {
  const allowed = useCan('companies.meetings')
  const adminName = usePlatformAdminName()
  const found = useMeetingAt(allowed ? meeting : null, { on, zone, known })
  const item = found?.state === 'found' ? found.item : null
  let body: ReactNode = null
  if (meeting !== null && !allowed) {
    body = <p className="text-ui text-foreground">{noAccessWords(MEETINGS_PAGE, adminName)}</p>
  } else if (found?.state === 'found') {
    body = <Meeting key={found.item.key} item={found.item} />
  } else if (found?.state === 'gone') {
    body = (
      <EmptyState title={MEETING_GONE_TITLE} description={MEETING_GONE_WORDS} headingLevel={3} />
    )
  } else if (found?.state === 'failed') {
    body = <ErrorState error={found.error} context={MEETING_FAILED} onRetry={found.again} />
  } else if (found?.state === 'loading') {
    body = (
      <Pending label={LOADING_MEETING}>
        <div className="flex flex-col gap-5">
          <SkeletonLines count={2} />
          <SkeletonLines count={5} />
        </div>
      </Pending>
    )
  }
  return (
    <PanelShell
      open={meeting !== null}
      onClose={onClose}
      slot="meeting"
      icon={Building2}
      title={item?.company_name?.trim() || CLIENT_MEETING}
      description={item ? (whenWords(asEvent(item), zone) ?? undefined) : undefined}
      returnFocus={returnFocus}
    >
      {body}
    </PanelShell>
  )
}
