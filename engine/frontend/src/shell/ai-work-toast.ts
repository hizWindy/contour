/**
 * The id of the notice that says an AI task has ended (`ai-work.tsx`). A page that says it in its
 * own words, like Board's "Northwind is ready.", gives its message the same id: two messages with
 * one id are one on the screen, whichever comes first (PLAN-V41 T2-11).
 */
export function aiWorkToast(taskId: string): string {
  return `ai-work-${taskId}`
}
