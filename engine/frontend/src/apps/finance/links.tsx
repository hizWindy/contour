/**
 * Finance's own entry in Ctrl+K (PLAN-V35 T2-4): "New claim", which opens My claims with the form
 * open. The pages themselves ("My claims", and "Claims to approve" with its tick) are listed by
 * the menu. Where sign-in is off a claim would belong to nobody, so the entry isn't offered.
 */
import { Plus } from 'lucide-react'
import { useMe } from '@/api/hooks/auth'
import { CommandItem } from '@/components/ui/command'
import type { CommandsProps } from '@/shell/nav'
import { NEW_CLAIM_HREF } from './paths'
import { NEW_CLAIM, NEW_CLAIM_KEYWORDS } from './words'

export function FinanceCommands({ go }: CommandsProps) {
  const signIn = useMe().data
  if (signIn?.state !== 'signed_in') return null
  return (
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
  )
}
