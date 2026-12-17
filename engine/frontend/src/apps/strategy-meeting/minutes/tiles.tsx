/**
 * Minutes' four tiles (PLAN-V38 choice 26), on the tab's faint-glass row (`TileRow`):
 *
 *   Latest meeting       its day, how long and who came, and where the minutes come from ("From
 *                        the live notes", or "Live notes and Microsoft Teams transcript")
 *   Ready to send        what is still to go, then "All sent" (`readyTile`)
 *   Projects discussed   "14 of 18", and the ones that weren't
 *   BD this quarter      the total, how the meeting moved it, and the last meeting's actions
 */
import { Money } from '@/components/money'
import { TileLine } from '@/components/tile'
import { melbourneDate } from '@/lib/format'
import { centsToDecimal, formatMoney } from '@/lib/money'
import { ICONS } from '../kit/icons'
import { QuickTile, TileRow } from '../kit/tile-row'
import { dayWords } from '../kit/words'
import { readyTile, type Part } from './parts'
import type { Minutes } from './queries'
import {
  BD_SAME,
  BD_THIS_QUARTER,
  bdChangeWords,
  LATEST_MEETING,
  lengthWords,
  notDiscussedWords,
  ofWords,
  PROJECTS_DISCUSSED,
  READY_TO_SEND,
} from './words'

export function MinutesTiles({ minutes, parts }: { minutes: Minutes; parts: readonly Part[] }) {
  const today = melbourneDate()
  const ready = readyTile(minutes, parts)
  const moved = minutes.bd_now_cents - minutes.bd_now_start_cents
  const movedWords =
    moved === 0
      ? BD_SAME
      : bdChangeWords(
          moved > 0 ? 'up' : 'down',
          formatMoney(centsToDecimal(Math.abs(moved)), {
            currency: 'AUD',
            decimals: 0,
            compact: true,
          }),
        )
  const transcript = minutes.transcript_read_at !== null
  const Source = transcript ? ICONS.uploadTranscript : ICONS.talk

  return (
    <TileRow>
      <QuickTile
        name="latest"
        title={LATEST_MEETING}
        figure={dayWords(minutes.meeting_on, today)}
        icon={ICONS.minutes}
        line={lengthWords(minutes.minutes_long, minutes.came.length)}
      >
        {/* A second line, in line with the first: the tile's own padding, a little closer. */}
        <TileLine className="-mt-2 flex items-start gap-1.5 text-caption text-pretty">
          <Source aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
          {minutes.source_words}
        </TileLine>
      </QuickTile>
      <QuickTile
        name="ready"
        title={READY_TO_SEND}
        figure={ready.figure}
        icon={ICONS.sendAll}
        line={ready.line}
      />
      <QuickTile
        name="discussed"
        title={PROJECTS_DISCUSSED}
        figure={ofWords(minutes.discussed, minutes.projects)}
        icon={ICONS.keyProjects}
        line={notDiscussedWords(minutes.not_discussed)}
      />
      <QuickTile
        name="bd"
        title={BD_THIS_QUARTER}
        figure={
          <Money value={centsToDecimal(minutes.bd_now_cents)} currency="AUD" decimals={0} compact />
        }
        icon={ICONS.realisticTotal}
        line={movedWords}
      >
        <TileLine className="-mt-2 text-caption text-pretty">{minutes.last_words}</TileLine>
      </QuickTile>
    </TileRow>
  )
}
