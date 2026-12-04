/**
 * A call note Claude is still sorting, on its card in Call logs and in the Assistant's card: the
 * shared "AI is working" piece (PLAN-V31 T2-3), "Reading your note on Northwind", with its two
 * steps from the server's `stage` ("Reading the note", then "Sorting it") and, once the server
 * knows it, the usual time. Sorting takes seconds, so it doesn't say you can leave.
 *
 * Still grey lines under it only show where the parts will be.
 */
import { AiWorking, aiTask } from '@/components/ai-working'
import { Skeleton } from '@/components/ui/skeleton'
import { YOUR_NOTE } from './words'

export interface NoteSortingProps {
  /** The company it is on (`sortingName`), or null: "Reading your note". */
  company: string | null
  /** The server's `stage`: how many of the 2 steps are done. None before the first answer. */
  stage?: number | null
  /** How long a sort usually takes, in seconds, while it runs. */
  usualSeconds?: number | null
}

export function NoteSorting({ company, stage, usualSeconds }: NoteSortingProps) {
  const task = aiTask('call_notes', company ?? '')
  return (
    <div data-slot="note-sorting" className="flex flex-col gap-3">
      <AiWorking
        {...task}
        subject={company ? task.subject : YOUR_NOTE}
        state="working"
        stage={stage}
        usualSeconds={usualSeconds}
      />
      <div aria-hidden="true" className="flex flex-col gap-2">
        <Skeleton className="h-4 w-11/12" />
        <Skeleton className="h-4 w-2/3" />
      </div>
    </div>
  )
}
