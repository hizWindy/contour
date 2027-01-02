/**
 * Whose client meetings Table and Board show (PLAN-V41 choice 15): My meetings at the start, each
 * time, then My team and All one press away. The words are Meetings' own. "My team" is left out when
 * HubSpot has no teams, unless the address asks for it, so the choice in use always shows.
 */
import type { MeetingRange } from '@/api/hooks/meetings'
import type { MeetingWho } from '@/api/types'
import { WHO_LABEL, WHO_WORDS } from '@/apps/companies/meetings/words'
import { Segmented } from '@/components/motion'

const WHOSE: readonly MeetingWho[] = ['mine', 'team', 'all']

export function Whose({
  who,
  team,
  onChange,
}: {
  who: MeetingWho
  /** What the server said of this person's team last. */
  team: MeetingRange['team_state'] | undefined
  onChange: (who: MeetingWho) => void
}) {
  const offered = WHOSE.filter(
    (value) => value !== 'team' || who === 'team' || team !== 'none_in_hubspot',
  )
  return (
    <Segmented
      aria-label={WHO_LABEL}
      options={offered.map((value) => ({ value, label: WHO_WORDS[value] }))}
      className="max-sm:flex max-sm:w-full max-sm:*:flex-1"
      value={who}
      onChange={onChange}
    />
  )
}
