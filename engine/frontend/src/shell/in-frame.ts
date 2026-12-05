import { createContext } from 'react'

/**
 * True inside the app frame (its menu, top bar and connection bar are on screen). Outside it, a
 * full error page fills the screen and runs its own connection checks (PLAN-V15 T2-4).
 */
export const InFrameContext = createContext(false)

/**
 * The page itself, in the frame: where "Skip to the page" puts the focus, and where a sheet from
 * the bottom puts it after going to another page (PLAN-V33 T5-3).
 */
export const MAIN_ID = 'page'
