/**
 * Finance's own entries in Ctrl+K (PLAN-V35 T2-4, T3-4):
 *
 * - **"New claim"** opens My claims with the form open. Where sign-in is off a claim would belong
 *   to nobody, so it isn't offered.
 * - **"Load a card statement"** opens Card coding with the statement's sheet open, for someone
 *   with the "Code the card statement" tick who may change things (never a Viewer).
 *
 * The pages themselves ("My claims", and "Claims to approve" and "Card coding" with their ticks)
 * are listed by the menu.
 */
import { FileUp, Plus } from 'lucide-react'
import { useMe } from '@/api/hooks/auth'
import { useCanWrite } from '@/auth/can'
import { CommandItem } from '@/components/ui/command'
import type { CommandsProps } from '@/shell/nav'
import { LOAD_A_STATEMENT, LOAD_KEYWORDS } from './card/words'
import { LOAD_STATEMENT_HREF, NEW_CLAIM_HREF } from './paths'
import { NEW_CLAIM, NEW_CLAIM_KEYWORDS } from './words'

export function FinanceCommands({ go }: CommandsProps) {
  const signIn = useMe().data
  const coder = useCanWrite('finance.card_coding')
  return (
    <>
      {signIn?.state === 'signed_in' ? (
        <CommandItem
          value={NEW_CLAIM}
          keywords={NEW_CLAIM_KEYWORDS}
          onSelect={() => {
            go(NEW_CLAIM_HREF)
          }}
        >
          <Plus aria-hidden="true" />
          <span>{NEW_CLAIM}</span>
        </CommandItem>
      ) : null}
      {coder ? (
        <CommandItem
          value={LOAD_A_STATEMENT}
          keywords={LOAD_KEYWORDS}
          onSelect={() => {
            go(LOAD_STATEMENT_HREF)
          }}
        >
          <FileUp aria-hidden="true" />
          <span>{LOAD_A_STATEMENT}</span>
        </CommandItem>
      ) : null}
    </>
  )
}
