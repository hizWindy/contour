/**
 * A deal's two scores on its page (PLAN-V40 T3-1, choices 1 to 3 and 16): Admin, how much of the
 * deal's HubSpot checklist is done, and Engagement, how much the client talks to us. Each is a
 * number, its band's word and an icon, never colour alone: "Admin 70 · Fair". The bands take
 * DESIGN.md's result colours, on the icon only (TBC at the look):
 *
 * - **Strong** (75 and up): the signal's three bars, Olive (`text-pass`);
 * - **Fair** (50 to 74): two bars, Ochre (`text-review`);
 * - **Weak** (under 50): one bar, Terracotta (`text-destructive`);
 * - **not known yet** (`value` null, with its `note`): the dashed circle of a check that can't say
 *   yet, in the quieter ink: "Engagement not known".
 *
 * **A click, or Enter, opens what it lost** (choice 16): a popover on a laptop, a sheet from the
 * bottom on a phone. First what it counted ("7 of 10 checklist items done.", "35 of 100 points."),
 * then its note when it couldn't count something ("Our HubSpot copy has no meetings yet, so this
 * score leaves meetings out.", Engagement out of 75), then a line for each thing it lost: what it
 * is, what we found and, for Engagement, its points ("Last real contact · 42 days ago · 10 of
 * 40"). An Admin item is worth one, so its lines have no points. The words are the server's.
 *
 * The Deals list shows both numbers in quiet words on each row (`row.tsx`).
 */
import { CircleDashed, SignalHigh, SignalLow, SignalMedium, type LucideIcon } from 'lucide-react'
import { useState } from 'react'
import type { Schemas } from '@/api/types'
import { BottomSheet } from '@/components/bottom-sheet'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { scoreWords, type ScoreBand, type ScoreName } from './words'
import { LOST_HEADS, NOTHING_LOST, pointsWords, scoreSummary } from './page-words'

type DealScore = Schemas['DealScore']

/** Each band's icon and colour token: the icon carries the colour, the words say the band. */
const BAND_ICON: Record<ScoreBand, { icon: LucideIcon; tone: string }> = {
  strong: { icon: SignalHigh, tone: 'text-pass' },
  fair: { icon: SignalMedium, tone: 'text-review' },
  weak: { icon: SignalLow, tone: 'text-destructive' },
}

/**
 * The band's icon: a signal of three bars, the band's bars in its colour over the empty ones in
 * the border's, so Weak's one bar still reads as a meter. A score not known yet has the dashed
 * circle, in the quieter ink.
 */
export function BandIcon({ band, className }: { band: ScoreBand | null; className?: string }) {
  if (!band) {
    return (
      <CircleDashed
        aria-hidden="true"
        data-band="none"
        className={cn('size-4 shrink-0 text-muted-foreground', className)}
      />
    )
  }
  const { icon: Icon, tone } = BAND_ICON[band]
  return (
    <span
      aria-hidden="true"
      data-band={band}
      className={cn('relative inline-flex size-4 shrink-0', tone, className)}
    >
      <SignalHigh className="absolute inset-0 size-4 text-border" />
      <Icon className="absolute inset-0 size-4" />
    </span>
  )
}

/** What a score counted, its note, and each thing it lost. */
function LostPoints({ name, score }: { name: ScoreName; score: DealScore }) {
  const known = score.value !== null
  // An Admin item is worth one: its lines need no points.
  const points = name === 'engagement'
  return (
    <div className="flex flex-col gap-3 text-ui">
      {known ? <p>{scoreSummary(name, score.got, score.of)}</p> : null}
      {score.note ? <p className="text-muted-foreground">{score.note}</p> : null}
      {known && score.lost.length === 0 ? (
        <p className="text-muted-foreground">{NOTHING_LOST}</p>
      ) : null}
      {score.lost.length > 0 ? (
        <table className="w-full border-collapse">
          <caption className="sr-only">{LOST_HEADS.caption}</caption>
          <thead className="sr-only">
            <tr>
              <th scope="col">{LOST_HEADS.what}</th>
              <th scope="col">{LOST_HEADS.found}</th>
              {points ? <th scope="col">{LOST_HEADS.points}</th> : null}
            </tr>
          </thead>
          <tbody className="divide-y">
            {score.lost.map((point) => (
              <tr key={`${point.kind}-${point.field ?? point.label}`} data-lost={point.kind}>
                <th scope="row" className="py-1.5 pr-3 text-left align-top font-normal">
                  {point.label}
                </th>
                <td className="py-1.5 pr-3 align-top text-muted-foreground">{point.detail}</td>
                {points ? (
                  <td className="py-1.5 text-right align-top whitespace-nowrap tabular-nums">
                    {pointsWords(point.got, point.of)}
                  </td>
                ) : null}
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

/**
 * One score on the verdict's row: "Admin 70 · Fair", a quiet button that opens what it lost. Its
 * words are its name for a screen reader, and the popover or sheet takes the same words as its own.
 */
export function ScoreButton({ name, score }: { name: ScoreName; score: DealScore }) {
  const phone = useMediaQuery(PHONE)
  const [open, setOpen] = useState(false)
  const words = scoreWords(name, score)
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      data-score={name}
      aria-haspopup="dialog"
      aria-expanded={open}
      className="-mx-2 px-2 font-normal touch:h-11"
      onClick={
        phone
          ? () => {
              setOpen(true)
            }
          : undefined
      }
    >
      <BandIcon band={score.band} />
      <span className="underline decoration-input underline-offset-4">{words}</span>
    </Button>
  )
  if (phone) {
    return (
      <>
        {button}
        <BottomSheet open={open} onOpenChange={setOpen} title={words}>
          <LostPoints name={name} score={score} />
        </BottomSheet>
      </>
    )
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{button}</PopoverTrigger>
      <PopoverContent align="start" aria-label={words} className="w-96 max-w-[calc(100vw-2rem)]">
        <p className="flex items-center gap-2 font-semibold">
          <BandIcon band={score.band} />
          {words}
        </p>
        <LostPoints name={name} score={score} />
      </PopoverContent>
    </Popover>
  )
}

/** Both scores, Admin then Engagement, or nothing from a server that doesn't send them. */
export function Scores({ scores }: { scores: Schemas['DealScores'] | undefined }) {
  if (!scores) return null
  return (
    <>
      <ScoreButton name="admin" score={scores.admin} />
      <ScoreButton name="engagement" score={scores.engagement} />
    </>
  )
}
