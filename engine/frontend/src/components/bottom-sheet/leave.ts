import { createContext, useContext } from 'react'

/** Closes the sheet, then runs `then` once the sheet's step in the browser's history is gone. */
export type Leave = (then: () => void) => void

export const LeaveContext = createContext<Leave | null>(null)

const AT_ONCE: Leave = (then) => {
  then()
}

/**
 * For a part inside a `BottomSheet` that leaves the page in code, like a search that opens
 * Companies: `leave(() => navigate('/companies?q=Northwind'))`. The sheet closes, its history step
 * goes, then the page changes, so Back from the new page comes back to the page under the sheet.
 * A plain link inside a sheet needs none of this: the sheet does it for its links. Outside a
 * sheet, `then` runs at once.
 */
export function useLeaveSheet(): Leave {
  return useContext(LeaveContext) ?? AT_ONCE
}
