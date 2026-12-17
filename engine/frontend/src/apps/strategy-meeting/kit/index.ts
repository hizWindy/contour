/**
 * The Strategy meeting tab's design kit (PLAN-V38 T1-4, choices 29 to 37). Presentational only:
 * props in, nothing fetched. It loads with the tab's pages, never in the first visit.
 *
 *   TileRow, QuickTile     the row of tiles on faint glass, and a tile with one big number
 *   ProjectSection         a section's header (its colour mark, count and total) and its fold
 *   RollingMoney           an amount in A$ that rolls when a filter changes it
 *   ProjectList, ProjectRow, ProjectHeads
 *                          the projects: a card, two lines, or the seven columns, by the list's box
 *   SectionMark            a section's short colour bar, and SECTION_TONES, which colour each has
 *   SaveBar                Status updates' floating save bar
 *   MeetingFrame           the meeting screen's frame, outside the app's frame
 *   WinPlanLines, AskList  a win plan's three lines with their sources, and its questions (T6-1)
 *   NewsList               news that matters, on the panel and the meeting screen (T6-4)
 *   ICONS, MARK_ICONS      choice 35's icons, each picked once
 */
export { ICONS, MARK_ICONS } from './icons'
export { MeetingFrame, WIDE, type MeetingFrameProps } from './meeting-frame'
export { NewsList, type NewsItemData, type NewsListProps } from './news'
export {
  ProjectHeads,
  ProjectList,
  ProjectRow,
  type DateMark,
  type ProjectGroup,
  type ProjectMark,
  type ProjectMarkKind,
  type ProjectNext,
  type ProjectRowData,
  type ProjectRowProps,
} from './project-row'
export { RollingMoney, type RollingMoneyProps } from './rolling-money'
export { SaveBar, type SaveBarProps, type SaveBarSaved } from './save-bar'
export { FOLD_MOTION_MAX, ProjectSection, type ProjectSectionProps } from './section'
export { SectionMark, type SectionTone } from './section-mark'
export { SECTION_TONES, type SectionKey } from './section-tones'
export { QuickTile, TileRow, type QuickTileProps } from './tile-row'
export {
  AskList,
  QUIET_LINK,
  WinPlanLines,
  type WinPlanLineData,
  type WinPlanLinesProps,
} from './win-plan'
