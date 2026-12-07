/**
 * The code picker (PLAN-V35 T3-4, choice 22): the accounts that can be picked, found by a code or
 * a name. The whole list is read once (a chart of accounts is a few hundred rows) and searched in
 * the browser, so a key shows its matches at once. Only the first 50 matches are drawn: the list
 * stays fast, and a longer one says to type more.
 *
 * It is open inside one line's panel: arrow keys move, Enter picks, and Esc closes the picker
 * only (the panel stays). An account that was switched off can't be picked, so it isn't listed.
 */
import { Check } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useCardAccounts, type CardAccount } from '@/api/hooks/finance-card'
import {
  Command,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { matchAccounts } from './files'
import {
  ACCOUNT_FACT,
  ACCOUNT_NONE_FOUND,
  ACCOUNT_SEARCH,
  ACCOUNTS_FAILED,
  ACCOUNTS_LOADING,
  moreAccounts,
} from './words'

/** How many matches are drawn at once. */
const SHOWN = 50

export interface AccountPickerProps {
  /** The account the line has now, marked in the list. */
  current: string | null
  disabled?: boolean
  onPick: (account: CardAccount) => void
  onClose: () => void
}

export function AccountPicker({ current, disabled = false, onPick, onClose }: AccountPickerProps) {
  const [text, setText] = useState('')
  const accounts = useCardAccounts()
  const all = accounts.data?.items
  const found = useMemo(() => matchAccounts(all ?? [], text), [all, text])
  const shown = found.slice(0, SHOWN)
  const more = found.length - shown.length
  return (
    <Command
      shouldFilter={false}
      label={ACCOUNT_FACT}
      data-slot="account-picker"
      className="rounded-lg border border-input bg-card"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          // Only the picker closes: the panel around it stays open.
          event.preventDefault()
          event.stopPropagation()
          onClose()
        }
      }}
    >
      <CommandInput
        autoFocus
        placeholder={ACCOUNT_SEARCH}
        value={text}
        className="touch:text-body"
        onValueChange={setText}
      />
      <CommandList aria-label={ACCOUNT_FACT} className="max-h-64">
        {accounts.isError ? (
          <p role="status" className="px-3 py-3 text-ui text-muted-foreground">
            {ACCOUNTS_FAILED}
          </p>
        ) : accounts.isPending ? (
          <p role="status" className="px-3 py-3 text-ui text-muted-foreground">
            {ACCOUNTS_LOADING}
          </p>
        ) : shown.length === 0 ? (
          <p role="status" className="px-3 py-3 text-ui text-muted-foreground">
            {ACCOUNT_NONE_FOUND}
          </p>
        ) : (
          <CommandGroup>
            {shown.map((account) => (
              <CommandItem
                key={account.code}
                value={account.code}
                disabled={disabled}
                className="touch:min-h-11"
                onSelect={() => {
                  onPick(account)
                }}
              >
                <span className="shrink-0 font-semibold tabular-nums">{account.code}</span>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="break-words">{account.name}</span>
                  {account.kind ? (
                    <span className="text-caption text-muted-foreground">{account.kind}</span>
                  ) : null}
                </span>
                {account.code === current ? (
                  <>
                    <Check aria-hidden="true" />
                    <span className="sr-only">, picked</span>
                  </>
                ) : null}
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {more > 0 ? (
          <p className="px-3 py-2 text-caption text-muted-foreground">
            {moreAccounts(more)}
          </p>
        ) : null}
      </CommandList>
    </Command>
  )
}
