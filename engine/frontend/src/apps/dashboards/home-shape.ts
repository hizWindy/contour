/**
 * The shape of the lines on Home's Reporting card (PLAN-V31 T3-2), shared by its frame
 * (`home-card.tsx`) and its lines (`home-lines.tsx`): one line's size, the same for a line and for
 * its room while it loads.
 *
 * A plain value in a file with no imports, on purpose: the lines load late, and a late file that
 * imports the first visit's own code (the frame, or a part with imports of its own) makes the build
 * split the first visit into more files. The frame hands the lines its room instead (`pending`).
 */

/** One line's shape: room for the module's name over its headline's name (two rows), loaded or not. */
export const LINE = 'flex min-h-15 items-center gap-3 px-6 py-2.5'
