/**
 * A panel that keeps its title and its words until it has gone (PLAN-V41 T2-11). Closing one takes
 * it out of the address, so the page has nothing for it any more while it still slides out: a
 * meeting's panel lost its words, and the Summary's sheet on a phone fell to half its height first.
 *
 * What it reads stops at once, as before: only what was on screen stays.
 */
import { useState } from 'react'
import { PanelShell, type PanelShellProps } from './booking/panel-shell'

export function KeptPanel({ title, description, children, ...shell }: PanelShellProps) {
  const now = { title, description, children }
  const [was, setWas] = useState(now)
  if (
    shell.open &&
    (was.title !== title || was.description !== description || was.children !== children)
  ) {
    setWas(now)
  }
  return <PanelShell {...shell} {...(shell.open ? now : was)} />
}
