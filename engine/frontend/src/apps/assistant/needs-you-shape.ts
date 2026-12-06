/**
 * The shape of Home's "Needs you today" rows (PLAN-V31 T3-2), shared by its frame (`needs-you.tsx`)
 * and its rows (`needs-you-rows.tsx`): how many, and one row's size, the same for a row and for its
 * room while it loads.
 *
 * Plain values in a file with no imports, on purpose: the rows load late, and a late file that
 * imports the first visit's own code (the frame, or a part with imports of its own) makes the build
 * split the first visit into more files. The frame hands the rows its room instead (`pending`).
 */

/** How many of Today's rows Home shows. */
export const NEEDS_YOU_COUNT = 3

/** One row: a link 56px tall at least, with its icon, its title and the line under it. */
export const ROW = 'flex min-h-14 items-center gap-3 px-6 py-2.5'

/**
 * "See all in Today"'s mark (`data-slot`), for the phone Home's sheet to give it the focus as it
 * closes when the big number that opened it has gone (nothing left to do).
 */
export const SEE_ALL_SLOT = 'needs-you-see-all'
