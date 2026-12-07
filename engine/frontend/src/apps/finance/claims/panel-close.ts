/**
 * How a part inside one of Finance's panels closes it (`shell.tsx`): after a claim is sent, or on
 * Cancel. It goes the panel's own way, so on a phone the sheet's history step is gone before the
 * page takes the panel out of the address.
 */
import { createContext, useContext } from 'react'

export const PanelCloseContext = createContext<() => void>(() => undefined)

/** Closes the panel this part is in. */
export function useClosePanel(): () => void {
  return useContext(PanelCloseContext)
}
