import { ChevronRight } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router'
import { GlassMenu } from '@/components/motion/glass'
import { useGlassRow } from '@/components/motion/glass-row'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  useSidebar,
} from '@/components/ui/sidebar'
import { PHONE, useMediaQuery } from '@/lib/use-media-query'
import { cn } from '@/lib/utils'
import { PageCount } from './menu-count'
import { useMenuList, type MenuGroup, type MenuRow } from './menu-list'
import { isHere, isWithin, type NavItem } from './nav'
import { TONE_CLASSES } from './tone'
import { SidebarAccount } from './user-menu'

const PLANNED_LABEL_ID = 'menu-planned'

/**
 * On a phone the menu is a panel over the page, so picking a page slides it shut and shows the
 * page. A project's own row only opens or closes its list, so it leaves the panel open. On a
 * laptop or tablet the menu stays where it is.
 */
function useCloseOnPhone(): () => void {
  const { isMobile, setOpenMobile } = useSidebar()
  return () => {
    if (isMobile) setOpenMobile(false)
  }
}

function MenuLink({
  item,
  pathname,
  planned = false,
  iconClassName,
}: {
  item: NavItem
  pathname: string
  /** A project still to be developed: quieter text, and the tooltip says so. */
  planned?: boolean
  /** A project's own colour on its icon (a one-page project's link). */
  iconClassName?: string
}) {
  const Icon = item.icon
  const here = isHere(pathname, item)
  const closeOnPhone = useCloseOnPhone()
  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        asChild
        isActive={here}
        tooltip={planned ? `${item.label} (to be developed)` : item.label}
        className={planned && !here ? 'text-muted-foreground' : undefined}
      >
        {/* A plain Link: this menu decides what counts as "here" (a lead card is in Results). */}
        <Link to={item.to} aria-current={here ? 'page' : undefined} onClick={closeOnPhone}>
          <Icon aria-hidden="true" className={cn('size-5', iconClassName)} />
          <span className="truncate">{item.label}</span>
          <PageCount item={item} />
        </Link>
      </SidebarMenuButton>
    </SidebarMenuItem>
  )
}

/** A page inside a project's dropdown, indented under the project's name, with its count. */
function SubLink({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon
  const here = isHere(pathname, item)
  const closeOnPhone = useCloseOnPhone()
  return (
    <SidebarMenuSubItem>
      <SidebarMenuSubButton
        asChild
        isActive={here}
        // 32px with a mouse, 44px for a finger and under 640px (PLAN-V26 T5-2).
        className="h-8 touch:h-11 data-active:font-semibold [&>svg]:size-5"
      >
        <Link to={item.to} aria-current={here ? 'page' : undefined} onClick={closeOnPhone}>
          <Icon aria-hidden="true" />
          <span className="truncate">{item.label}</span>
          <PageCount item={item} />
        </Link>
      </SidebarMenuSubButton>
    </SidebarMenuSubItem>
  )
}

/**
 * One project in the menu: a row with its name that opens and closes like a dropdown, with its
 * pages indented under it. It starts open. Closed, the row is marked when you are on one of its
 * pages, so you still see where you are.
 *
 * It sits in the plain rows' column with their gap, and has no padding of its own (PLAN-V33 T1-1,
 * choice 7), so every row is 2px from the next with a mouse and 4px on touch, its pages too: the
 * row and its pages are a column with the same gap, and the pages' list has no padding above or
 * below. It is still a group named by its row, so a screen reader hears "Assistant, group".
 *
 * When the whole menu is folded to icons, the project is one icon (`FoldedModule`), not one icon a
 * page, so the folded menu stays short (10 Dec 2026, at Al-khair's look).
 */
function ModuleGroup({ group, pathname }: { group: MenuGroup; pathname: string }) {
  const { app, pages } = group
  const { state, isMobile } = useSidebar()
  const [open, setOpen] = useState(true)
  const Icon = app.icon
  const labelId = `menu-${app.id}`

  if (state === 'collapsed' && !isMobile) {
    return <FoldedModule group={group} pathname={pathname} labelId={labelId} />
  }

  const inside = pages.some((item) => isHere(pathname, item))
  return (
    <SidebarGroup role="group" aria-labelledby={labelId} className="p-0">
      <SidebarMenu>
        <Collapsible asChild open={open} onOpenChange={setOpen}>
          <SidebarMenuItem className="group/collapsible flex flex-col gap-0.5 touch:gap-1">
            <CollapsibleTrigger asChild>
              <SidebarMenuButton id={labelId} isActive={!open && inside}>
                <Icon
                  aria-hidden="true"
                  className={app.tone ? TONE_CLASSES[app.tone].icon : undefined}
                />
                <span className="truncate">{app.name}</span>
                <ChevronRight
                  aria-hidden="true"
                  className="ml-auto size-4! transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]/collapsible:rotate-90"
                />
              </SidebarMenuButton>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <SidebarMenuSub className="py-0">
                {pages.map((item) => (
                  <SubLink key={item.to} item={item} pathname={pathname} />
                ))}
              </SidebarMenuSub>
            </CollapsibleContent>
          </SidebarMenuItem>
        </Collapsible>
      </SidebarMenu>
    </SidebarGroup>
  )
}

/**
 * A project in the menu folded to icons: one icon, in the project's colour, with its name as a
 * tooltip. It opens a small list to its right, headed by the project's name, with its pages and
 * their counts, the page you are on in bold. The icon is marked while you are on one of its pages,
 * so you still see where you are. Picking a page goes there and closes the list.
 *
 * The group's name is there for a screen reader, with no box: the menu's folded label is a 32px
 * box pulled 32px up, so it would sit over the row above and take its clicks, its tooltip and its
 * glass.
 */
function FoldedModule({
  group,
  pathname,
  labelId,
}: {
  group: MenuGroup
  pathname: string
  labelId: string
}) {
  const { app, pages } = group
  const Icon = app.icon
  const inside = pages.some((item) => isHere(pathname, item))
  return (
    <SidebarGroup role="group" aria-labelledby={labelId} className="p-0">
      <span id={labelId} className="sr-only">
        {app.name}
      </span>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <SidebarMenuButton
                  isActive={inside}
                  tooltip={app.name}
                  className="data-[state=open]:bg-sidebar-accent"
                >
                  <Icon
                    aria-hidden="true"
                    className={app.tone ? TONE_CLASSES[app.tone].icon : undefined}
                  />
                  <span className="truncate">{app.name}</span>
                </SidebarMenuButton>
              </DropdownMenuTrigger>
              {/* 16px from the icon: just past the menu's edge (the icon ends 12px in from it). */}
              <DropdownMenuContent side="right" align="start" sideOffset={16} className="w-56">
                <DropdownMenuLabel>{app.name}</DropdownMenuLabel>
                {pages.map((item) => (
                  <FoldedPage key={item.to} item={item} pathname={pathname} />
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  )
}

/** A page in a folded project's list: its icon, its name and its count, bold while you are on it. */
function FoldedPage({ item, pathname }: { item: NavItem; pathname: string }) {
  const Icon = item.icon
  const here = isHere(pathname, item)
  return (
    <DropdownMenuItem
      asChild
      className={cn('touch:min-h-11', here && 'bg-accent-soft font-semibold text-accent-ink')}
    >
      <Link to={item.to} aria-current={here ? 'page' : undefined}>
        <Icon aria-hidden="true" />
        <span className="truncate">{item.label}</span>
        <PageCount item={item} />
      </Link>
    </DropdownMenuItem>
  )
}

/**
 * The projects still to be developed. Home shows them as cards, so here they fold into one quiet
 * row that starts closed, and opens by itself on one of their pages. Folded to icons, the menu
 * shows each one's icon (with its name as a tooltip), so they can always be reached.
 *
 * It keeps the bigger gap above it (its own padding), as the menu's foot does: the two places the
 * menu's rhythm breaks on purpose (PLAN-V33 choice 7). Inside, its rows keep the menu's gap, and
 * its row is as tall as the others on touch, with its words where theirs start (past the icon).
 * Folded to icons, its name is for a screen reader only, with no box, as a project's is.
 */
function PlannedGroup({ items, pathname }: { items: readonly NavItem[]; pathname: string }) {
  const { state, isMobile } = useSidebar()
  // Its row has the menu's glass too: the pane slides to it like to any other row.
  const glass = useGlassRow(false)
  const inside = items.some((item) => isWithin(pathname, item.to))
  const [open, setOpen] = useState(inside)
  // Opening one of their pages opens the row (set while rendering, not in an effect).
  const [wasInside, setWasInside] = useState(inside)
  if (inside !== wasInside) {
    setWasInside(inside)
    if (inside) setOpen(true)
  }
  const links = (
    <SidebarMenu>
      {items.map((item) => (
        <MenuLink key={item.to} item={item} pathname={pathname} planned />
      ))}
    </SidebarMenu>
  )

  if (state === 'collapsed' && !isMobile) {
    return (
      <SidebarGroup role="group" aria-labelledby={PLANNED_LABEL_ID}>
        <span id={PLANNED_LABEL_ID} className="sr-only">
          To be developed
        </span>
        <SidebarGroupContent>{links}</SidebarGroupContent>
      </SidebarGroup>
    )
  }

  return (
    <Collapsible asChild open={open} onOpenChange={setOpen}>
      <SidebarGroup
        role="group"
        aria-labelledby={PLANNED_LABEL_ID}
        className="group/planned gap-0.5 touch:gap-1"
      >
        {/* 36px in: past the rows' 8px padding, 20px icon and 8px gap, so the words line up. */}
        <SidebarGroupLabel asChild className="pl-9 touch:h-11">
          <CollapsibleTrigger
            id={PLANNED_LABEL_ID}
            className="relative isolate w-full justify-between hover:text-sidebar-accent-foreground"
            {...glass.handlers}
          >
            {glass.layers}
            <span>To be developed</span>
            <span className="flex items-center gap-1.5">
              {open ? null : (
                <span aria-hidden="true" className="text-caption tabular-nums">
                  {items.length}
                </span>
              )}
              <ChevronRight
                aria-hidden="true"
                className="size-4 transition-transform duration-(--duration-fast) ease-(--ease) group-data-[state=open]/planned:rotate-90"
              />
            </span>
          </CollapsibleTrigger>
        </SidebarGroupLabel>
        <CollapsibleContent>
          <SidebarGroupContent>{links}</SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  )
}

/** A plain row: Home, or a project with one page, with the project's colour on its icon. */
function RowLink({ row, pathname }: { row: MenuRow; pathname: string }) {
  const tone = row.app?.tone
  return (
    <MenuLink
      item={row.item}
      pathname={pathname}
      iconClassName={tone ? TONE_CLASSES[tone].icon : undefined}
    />
  )
}

/**
 * The left menu: Home, the projects with one page as plain links (Reporting first, PLAN-V31 choice
 * 24), then one dropdown per project with its own pages (from src/modules.ts), the projects still
 * to be developed (one row that starts closed), and the shared Admin at the bottom, with the
 * signed-in person's name and role under it (PLAN-V13 T1-6). It folds to icons, and each icon
 * keeps a tooltip with its name: a project with several pages is one icon that opens its pages. A
 * page shows as selected while you are on it or inside it. A page may show a count at the end of
 * its row, like Call logs' calls to confirm (PLAN-V17 T3-7, `NavItem.count`). Only the projects
 * this person may use are drawn, so a count is asked for only by someone who sees its project.
 *
 * Every row is the same distance from the next: 2px with a mouse, 4px on touch and under 640px
 * (PLAN-V33 T1-1). The gap is bigger only above "To be developed" and above the foot.
 */
export function AppSidebar() {
  const { pathname } = useLocation()
  // Home, the projects with one page as plain links (Reporting first, PLAN-V31 choice 24), then the
  // projects with more pages, from the list the phone's Menu shares (`menu-list.ts`).
  const { rows, groups, planned, admin } = useMenuList()
  // Under 640px the menu is the Menu at the bottom of the page, from the same list
  // (`bottom-menu.tsx`, PLAN-V33 T5-4). From 640 to 767px it is still a panel from the left.
  const phone = useMediaQuery(PHONE)
  if (phone) return null
  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex min-w-0 flex-col px-2 py-1 group-data-[collapsible=icon]:hidden">
          <span className="text-section font-semibold text-foreground">Contour</span>
          <span className="text-caption text-muted-foreground">Commercial Interiors</span>
        </div>
      </SidebarHeader>
      <GlassMenu aria-label="Main menu" className="flex min-h-0 flex-1 flex-col">
        <SidebarContent>
          <SidebarGroup>
            {/* One column with one gap: the plain rows, then each project with its pages, so every
                row is 2px from the next (4px on touch). PLAN-V33 T1-1, choice 7. */}
            <SidebarGroupContent className="flex flex-col gap-0.5 touch:gap-1">
              <SidebarMenu>
                {rows.map((row) => (
                  <RowLink key={row.item.to} row={row} pathname={pathname} />
                ))}
              </SidebarMenu>
              {groups.map((group) => (
                <ModuleGroup key={group.app.id} group={group} pathname={pathname} />
              ))}
            </SidebarGroupContent>
          </SidebarGroup>
          {planned.length > 0 ? <PlannedGroup items={planned} pathname={pathname} /> : null}
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border">
          <SidebarMenu>
            {admin ? <MenuLink item={admin} pathname={pathname} /> : null}
            <SidebarAccount />
          </SidebarMenu>
        </SidebarFooter>
      </GlassMenu>
      <SidebarRail />
    </Sidebar>
  )
}
