/**
 * Which deal to open (PLAN-V29 T5-6, choice 38): "What's next on the Northwind deal?", typed or
 * said, when the command step isn't sure which deal it means. A deal it is sure of never comes
 * here: the voice bar opens its page at once (`voice/hand-over.ts`).
 *
 * - **Likely** (its company was only a likely match): the one deal as a suggestion, in PLAN-V25's
 *   suggestion part, "Northwind fitout, Northwind Pty Ltd?" with the server's reason, and Use it.
 * - **Unsure:** "Which Sample Freight Pty Ltd deal?", with the server's line ("Sample Freight Pty
 *   Ltd has 4 active deals. Pick one."), and the deals to pick from, off track first, as the Deals
 *   tab orders them (up to 5). Each says what tells it apart: its stage, its rating in the Deals
 *   tab's own words with its top flag (PLAN-V32 T1-1), and its owner, and its company when they
 *   differ.
 * - **A pick** opens the deal's page on the Deals tab, and the card closes. Cancel, or Esc, closes
 *   it. The arrow keys move between the deals, and Enter picks.
 *
 * It takes no turns of the voice bar's conversation (`store.ts`): the pick is a tap or a key.
 */
import { useNavigate } from 'react-router'
import type { AssistantCommand, AssistantDealHit } from '@/api/types'
import { RATING_WORDS } from '@/apps/deals/words'
import { MicSheet, MicSheetTitle } from '@/components/motion/mic-sheet'
import { Button } from '@/components/ui/button'
import { toastsAbove } from '@/lib/toasts-above'
import { dealPath } from '../voice/hand-over'
import { ChoiceList } from './parts'
import { SuggestPart } from './suggest'
import { CANCEL, DEAL, WHICH_DEAL } from './words'

/** The card's width, as the review card's. */
const WIDTH = 'w-[min(32rem,calc(100vw-2rem))]'

/**
 * What tells one deal from the others: "Qualified Deal · Off track: No next step · Jo Sample". The
 * rating is in the Deals tab's own words.
 */
function detailOf(hit: AssistantDealHit, withCompany: boolean): string {
  const words = RATING_WORDS[hit.rating]
  const rating = hit.top_flag ? `${words}: ${hit.top_flag}` : words
  return [withCompany ? hit.company.name : null, hit.stage, rating, hit.owner]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' · ')
}

export interface DealCardProps {
  command: AssistantCommand
  open: boolean
  onClose: () => void
}

export function DealCard({ command, open, onClose }: DealCardProps) {
  const navigate = useNavigate()
  const found = command.deal?.found ?? null
  const choices = command.deal?.choices ?? []
  const companies = new Set(choices.map((hit) => hit.company.key)).size > 1
  const go = (hit: AssistantDealHit): void => {
    onClose()
    void navigate(dealPath(hit.id))
  }
  return (
    <MicSheet
      open={open}
      opener={null}
      className={WIDTH}
      onOpenChange={(next) => {
        if (!next) onClose()
      }}
    >
      <div data-slot="review-card" data-action="open_deal" className="flex flex-col gap-4 p-5">
        <MicSheetTitle className="text-body">{command.read_back || WHICH_DEAL}</MicSheetTitle>
        {found ? (
          <SuggestPart
            box="company"
            label={DEAL}
            level="likely"
            suggestion={`${found.name}, ${found.company.name}`}
            reason={command.unsure}
            question={WHICH_DEAL}
            choices={[{ id: found.id, title: found.name, detail: detailOf(found, true) }]}
            onPick={() => {
              go(found)
            }}
          />
        ) : (
          <ChoiceList
            // The server's line names the choices: "Sample Freight Pty Ltd has 4 active deals."
            label={command.unsure?.trim() || WHICH_DEAL}
            box="company"
            options={choices.map((hit) => ({
              id: hit.id,
              title: hit.name,
              detail: detailOf(hit, companies),
            }))}
            onPick={(id) => {
              const hit = choices.find((one) => one.id === id)
              if (hit) go(hit)
            }}
          />
        )}
      </div>
      <div ref={toastsAbove} className="flex justify-end gap-2 border-t px-5 py-3">
        <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={onClose}>
          {CANCEL}
        </Button>
      </div>
    </MicSheet>
  )
}
