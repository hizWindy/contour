/**
 * Project colour (DESIGN.md "Project colour"): one quiet tint per project, so a page shows at a
 * glance which project it belongs to. It goes on the project's icon tiles, its icon in the menu
 * and on its Home card, and nowhere else: buttons, text and status keep Navy and the
 * result colours.
 *
 * A project with no `tone` is Stone, like Reporting: its icon keeps the menu's own colour, and its
 * tiles are `bg-secondary text-muted-foreground`. Finance, Ops and Calendar are Stone too
 * (PLAN-V35 choice 6: no new colours), so their modules leave `tone` out and need no entry here.
 */
export type ProjectTone = 'lead' | 'companies'

export const TONE_CLASSES: Record<ProjectTone, { icon: string; tile: string }> = {
  lead: {
    icon: 'text-lead',
    tile: 'bg-lead-soft text-lead-ink',
  },
  // The Companies page is Heath, a muted plum (PLAN-V10, TBC).
  companies: {
    icon: 'text-companies',
    tile: 'bg-companies-soft text-companies-ink',
  },
}
