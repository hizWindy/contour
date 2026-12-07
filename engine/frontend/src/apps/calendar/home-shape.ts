/**
 * The shape of Home's Calendar card (PLAN-V35 T6-9), shared by its frame (`home-card.tsx`) and its
 * lines (`home-lines.tsx`): the body's height and one row's size, the same loaded or not, so the
 * cards under it never jump.
 *
 * Plain values in a file with no imports, on purpose: the lines load late, and a late file that
 * imports the first visit's own code makes the build split the first visit into more files. The
 * frame hands the lines its room instead (`pending`).
 */

/** How many events the card lists. The rest are counted: "And 2 more." */
export const HOME_ROWS = 3

/** The card's body: room for the day's name, three rows and "And 2 more.", whatever it holds. */
export const BODY = 'flex min-h-60 flex-col border-t'

/** The day's name over the rows: "Today", "Tomorrow" or "Monday". */
export const DAY_LINE = 'flex h-9 items-end px-6 text-caption font-semibold text-muted-foreground'

/** One event's row: its time, then its name over its mark (two rows of words), with or without. */
export const ROW = 'flex h-14 items-baseline gap-3 px-6 py-2'
