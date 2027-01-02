/**
 * The AI-made mark (PLAN-V31 T2-5, choice 21): one quiet label on what AI wrote, built from the
 * pre-read's. The Cpu icon and "Written by AI. Check it before you send it." It goes on the deal
 * review, the call prep script, the Research report, the Assistant's drafts and the pre-read.
 *
 * - **An edit changes it** to the pen and "Edited by you" (`edited`), where people can change the
 *   words: the pre-read, the call prep script and the Assistant's drafts. Where a teammate may have
 *   made the edit, like a key project's handover note, `by` names them: "Edited by Sam Sample".
 * - **`brief` says only "Written by AI",** for a part whose page already says to check it, like each
 *   of the pre-read's summaries.
 * - **`use` says "Check it before you use it."**, for words a person says rather than sends, like
 *   the lead card's What to say (PLAN-V34 T4-4).
 * - **`words` says when,** for what AI wrote before anyone came: "Written by AI at 6:41 am from
 *   your calls, meetings and deals." (Calendar's Summary, PLAN-V41 T2-7).
 * - **No motion of its own.** A page that fades one mark into the other wraps it, as the pre-read
 *   does with `FadeSwap`. Only the plain Cpu and pen icons, and never "AI-powered" (DESIGN.md's
 *   banned list).
 *
 *   <AiMadeMark edited={scriptEdited(guide)} />
 */
import { Cpu, PenLine } from 'lucide-react'
import { cn } from '@/lib/utils'
import { AI_MADE, AI_MADE_USE, EDITED_BY_YOU, editedByWords, WRITTEN_BY_AI } from './words'

export interface AiMadeMarkProps {
  /** The person changed the words: "Edited by you", with the pen. */
  edited?: boolean
  /** With `edited`: someone else made the edit, by name ("Edited by Sam Sample"). */
  by?: string | null
  /** Only "Written by AI", where the page already says to check it. */
  brief?: boolean
  /** "Check it before you use it.", for words a person says rather than sends. */
  use?: boolean
  /** Its own line, where it says when it was written. Not after an edit. */
  words?: string
  className?: string
}

export function AiMadeMark({
  edited = false,
  by = null,
  brief = false,
  use = false,
  words,
  className,
}: AiMadeMarkProps) {
  const Icon = edited ? PenLine : Cpu
  const someone = edited && by ? by.trim() : ''
  return (
    <span
      data-slot="ai-made"
      data-by={someone ? 'person' : edited ? 'you' : 'ai'}
      className={cn(
        'inline-flex items-start gap-1.5 text-caption text-muted-foreground',
        className,
      )}
    >
      <Icon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <span className="text-pretty">
        {someone
          ? editedByWords(someone)
          : edited
            ? EDITED_BY_YOU
            : (words ?? (brief ? WRITTEN_BY_AI : use ? AI_MADE_USE : AI_MADE))}
      </span>
    </span>
  )
}
