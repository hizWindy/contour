/**
 * The words of Ask your numbers (PLAN-V35 T5-5, choice 36; the plan's "Words on screen"). The
 * answer's own sentences, the questions and each refusal are the server's; these are only the
 * page's labels around them.
 */
import type { NumbersScope, NumbersWhen } from '@/api/hooks/report-helpers'

export const ASK_YOUR_NUMBERS = 'Ask your numbers'

/** The line over the list, when the server sends none. */
export const CAN_ANSWER = 'I can answer questions like…'

/** Under the title: what it does, and that the number is the report's own. */
export const ASK_HOW =
  'Pick a question, or type your own. Each number is counted the same way as on its report.'

/** For someone who can't type a question (a Viewer, PLAN-V35 T5-7): the list is the way in. */
export const PICK_HOW = 'Pick a question. Each number is counted the same way as on its report.'

export const YOUR_QUESTION = 'Your question'
export const QUESTION_HINT = 'How many first meetings have we booked?'
export const ASK = 'Ask'

/** When the number is for: now, or as it stood a week ago. */
export const AS_OF = 'As of'
export const WHEN_WORDS: Readonly<Record<NumbersWhen, string>> = {
  now: 'Now',
  week_ago: 'A week ago',
}

export const SCOPE_WORDS: Readonly<Record<NumbersScope, string>> = {
  team: 'Whole team',
  me: 'Just me',
}

/** The answer part's name, for a screen reader. */
export const ANSWER = 'Answer'

/** "Open BD pipeline": the link to the report the number is on. */
export function openReportWords(report: string): string {
  return `Open ${report}`
}

/** Said when AI chose the question from the person's own words. The number is still code's. */
export const AI_PICKED = 'AI matched your words to this question. The number is counted by code.'

/** While a picked question is counted: plain data, so no AI words. */
export const COUNTING = 'Counting your answer.'

/** What AI works on while it reads a typed question: "Reading your question". */
export const AI_SUBJECT = 'your question'

export const LOADING_QUESTIONS = 'Loading the questions.'
export const QUESTIONS_FAILED = 'The questions could not be loaded.'
export const ASK_FAILED = 'Your question could not be answered.'

/** With the list empty and nothing said by the server. */
export const NO_QUESTIONS = 'There is nothing to ask about yet.'
export const NO_QUESTIONS_NEXT = 'A question shows here for each report you can open.'

export const CLOSE = 'Close'
