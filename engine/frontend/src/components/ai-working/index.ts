/**
 * The "AI is working" piece and its words (PLAN-V31 T2-1). See ./ai-working.tsx for what it shows
 * and how to feed it, and ./words.ts for every line it says.
 *
 *   AiWorking   the piece: the title, what AI is doing now, the steps, the usual time, whether you
 *               can leave, and the wait for Claude; with done and failed
 *   aiTask      a task's verb, subject and steps (`AI_TASKS`), to spread on the piece
 *   doingCount  "Reading 12 news items", from a count the server sends
 *   readingNow  the same, from a task's `stage_count` (T2-3)
 *   AiMadeMark  "Written by AI. Check it before you send it.", or "Edited by you" (T2-5)
 */
export { AiMadeMark, type AiMadeMarkProps } from './ai-made'
export { AiWorking, type AiWorkingProps } from './ai-working'
export {
  AI_MADE,
  AI_MADE_USE,
  AI_TASKS,
  AI_VERBS,
  AI_WORK_STATES,
  aiTask,
  aiTitle,
  CAN_LEAVE,
  doingCount,
  EDITED_BY_YOU,
  editedByWords,
  readingNow,
  usualTime,
  WRITTEN_BY_AI,
  type AiTask,
  type AiTaskKind,
  type AiVerb,
  type AiWorkState,
  type StageCount,
} from './words'
