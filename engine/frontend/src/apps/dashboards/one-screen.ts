/**
 * One screen (PLAN-V31 choice 28, T4-1): on a laptop, each report fits the screen, so nobody
 * scrolls to see it. From 1280 by 700 pixels up; a smaller window, a tablet or a phone keeps the
 * page that scrolls, as before (TBC at Al-khair's look).
 *
 * - **The page is the screen's height:** the title row with the tabs and Whose numbers, the
 *   question and its answer with the quick actions, 4 compact KPI cards, then the main chart (its
 *   side chart a tab beside it) and the top 3 of Do next, side by side, filling the rest.
 * - **"See all 8"** opens the whole list in a side panel, grouped, with every button.
 * - **Nothing is cut:** a name too long for its line ends with "..." and shows whole on hover, in
 *   the side panel and to a screen reader. A chart or list too tall for a short screen scrolls
 *   inside its card, never the page.
 */
import { useMediaQuery } from '@/lib/use-media-query'

/**
 * A laptop's screen, wide and tall enough for a whole report. CSS has the same size as the
 * `one-screen:` variant (`src/styles/index.css`): change both together.
 */
export const ONE_SCREEN = '(min-width: 1280px) and (min-height: 700px)'

/**
 * A short laptop screen, like 1280 by 800: the chart and Do next have no room to give, so the
 * "What changed" note takes one row (PLAN-V35 T5-7; the height is TBC at Al-khair's look).
 */
export const SHORT_SCREEN = '(max-height: 859px)'

/** The top rows of Do next a report shows at a glance (choice 31: few choices). */
export const GLANCE_ROWS = 3

export function useOneScreen(): boolean {
  return useMediaQuery(ONE_SCREEN)
}

export function useShortScreen(): boolean {
  return useMediaQuery(SHORT_SCREEN)
}
