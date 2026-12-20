/**
 * Which of a row's quick actions the People table needs (20 Dec 2026, `people-tools.tsx`): a slot
 * no row needs takes no room, and a row without a button in a slot keeps its place empty.
 */
import type { Person } from '@/api/hooks'
import { canDelete } from './people-delete-words'
import { canInvite } from './people-invite-words'

/** Whether a person's invite link can still be copied. */
export function canCopyInvite(person: Person): boolean {
  return canInvite(person) && person.invite?.can_copy === true && !person.invite.ended
}

export interface ToolSlots {
  copy: boolean
  send: boolean
  remove: boolean
}

/** The slots at least one row needs. A slot nobody needs takes no room. */
export function toolSlots(people: readonly Person[], myId: string | null): ToolSlots {
  return {
    copy: people.some(canCopyInvite),
    send: people.some((person) => canInvite(person)),
    remove: people.some((person) => canDelete(person, person.id === myId)),
  }
}
