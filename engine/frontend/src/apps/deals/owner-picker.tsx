/**
 * Whose deals (PLAN-V29 choice 36): Me first, then each teammate with active deals, then everyone,
 * each with how many active deals they have. A combobox (DESIGN.md "shadcn parts": pick one from
 * many), with a search box once the list is long. The picked one has a tick.
 *
 * A person whose account has no HubSpot owner has no Me: the list opens on everyone's deals, and
 * the page says why in the server's own words (`me_sentence`).
 */
import { ChevronsUpDown, Users } from 'lucide-react'
import { useState } from 'react'
import type { DealOwners } from '@/api/types'
import { Button } from '@/components/ui/button'
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatNumber } from '@/lib/format'
import { EVERYONE, EVERYONE_ID, ME, ME_ID, ownerWords, WHOSE } from './words'

interface OwnerOption {
  value: string
  label: string
  count: number
}

/** The picker's rows: Me (when there is one), the teammates, then everyone. */
function ownerOptions(owners: DealOwners | undefined): OwnerOption[] {
  if (!owners) return []
  const rows = owners.owners.map((owner) =>
    owner.is_me
      ? { value: ME_ID, label: ME, count: owner.deals }
      : { value: owner.owner_id, label: owner.name, count: owner.deals },
  )
  return [...rows, { value: EVERYONE_ID, label: EVERYONE, count: owners.everyone }]
}

export function OwnerPicker({
  owners,
  value,
  onChange,
}: {
  owners: DealOwners | undefined
  /** The owner picked: `me`, `everyone` or an owner id. */
  value: string
  onChange: (owner: string) => void
}) {
  const [open, setOpen] = useState(false)
  const options = ownerOptions(owners)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm" className="max-w-full touch:h-11">
          <Users aria-hidden="true" />
          <span className="text-muted-foreground">{WHOSE}:</span>{' '}
          <span className="min-w-0 truncate">{ownerWords(value, owners)}</span>
          <ChevronsUpDown aria-hidden="true" className="text-muted-foreground" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <Command>
          {options.length > 7 ? <CommandInput placeholder="Find an owner" /> : null}
          {/* cmdk names its list box from `label`, never from `aria-label`. */}
          <CommandList label={WHOSE}>
            <CommandEmpty>Nobody matches.</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const picked = option.value === value
                return (
                  <CommandItem
                    key={option.value}
                    value={`${option.label} ${option.value}`}
                    data-checked={picked}
                    onSelect={() => {
                      onChange(option.value)
                      setOpen(false)
                    }}
                  >
                    {/* Heard as "Sam Sample, 1 active deal, picked". The spaces sit between
                        the parts, where every browser keeps them. */}
                    <span className="min-w-0 flex-1 truncate">{option.label}</span>
                    <span className="sr-only">,</span>{' '}
                    <span className="text-caption text-muted-foreground tabular-nums">
                      {formatNumber(option.count)}
                    </span>{' '}
                    <span className="sr-only">
                      {option.count === 1 ? 'active deal' : 'active deals'}
                      {picked ? ', picked' : ''}
                    </span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
