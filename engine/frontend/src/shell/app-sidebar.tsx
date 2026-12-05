import { ChevronRight } from 'lucide-react'
import { Suspense, useState } from 'react'
import { Link, useLocation } from 'react-router'
import { GlassMenu } from '@/components/motion/glass'
import { useGlassRow } from '@/components/motion/glass-row'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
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
import { PLANNED } from '@/modules'
import { useIsPlatformAdmin } from '@/auth/can'
import { useVisibleModules, useVisiblePages } from './visible-modules'
import { ADMIN, HOME, isHere, isWithin, type AppModule, type NavItem } from './nav'
import { TONE_CLASSES } from './tone'
import { SidebarAccount } from './user-menu'
import { cn } from '@/lib/utils'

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

/**
 * A page's count at the end of its row (`NavItem.count`), if it has one. Its code may load late
 * (Call logs' does), so it draws nothing until it is there.
 */
function PageCount({ item }: { item: NavItem }) {
  const Count = item.count
  return Count ? (
    <Suspense fallback={null}>
      <Count />
    </Suspense>
  ) : null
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
 * When the whole menu is folded to icons there is no room for the row, so the pages show as plain
 * icons (each with its name as a tooltip), and they can always be reached. The group's name is
 * still there for a screen reader, and takes no room.
 */
function ModuleGroup({ app, pathname }: { app: AppModule; pathname: string }) {
  const { state, isMobile } = useSidebar()
  const [open, setOpen] = useState(true)
  const pages = useVisiblePages(app.pages)
  const Icon = app.icon
  const labelId = `menu-${app.id}`

  if (pages.length === 0) return null

  if (state === 'collapsed' && !isMobile) {
    return (
      <SidebarGroup role="group" aria-labelledby={labelId} className="p-0">
        <SidebarGroupLabel id={labelId}>{app.name}</SidebarGroupLabel>
        <SidebarGroupContent>
          <SidebarMenu>
            {pages.map((item) => (
              <MenuLink key={item.to} item={item} pathname={pathname} />
            ))}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    )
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
 * The projects still to be developed. Home shows them as cards, so here they fold into one quiet
 * row that starts closed, and opens by itself on one of their pages. Folded to icons, the menu
 * shows each one's icon (with its name as a tooltip), so they can always be reached.
 *
 * It keeps the bigger gap above it (its own padding), as the menu's foot does: the two places the
 * menu's rhythm breaks on purpose (PLAN-V33 choice 7). Inside, its rows keep the menu's gap, and
 * its row is as tall as the others on touch, with its words where theirs start (past the icon).
 */
function PlannedGroup({ pathname }: { pathname: string }) {
  const { state, isMobile } = useSidebar()
  // Its row has the menu's glass too: the pane slides to it like to any other row.
  const glass = useGlassRow(false)
  const inside = PLANNED.some((project) => isWithin(pathname, project.to))
  const [open, setOpen] = useState(inside)
  // Opening one of their pages opens the row (set while rendering, not in an effect).
  const [wasInside, setWasInside] = useState(inside)
  if (inside !== wasInside) {
    setWasInside(inside)
    if (inside) setOpen(true)
  }
  const links = (
    <SidebarMenu>
      {PLANNED.map(({ to, name, icon }) => (
        <MenuLink key={to} item={{ to, label: name, icon }} pathname={pathname} planned />
      ))}
    </SidebarMenu>
  )

  if (state === 'collapsed' && !isMobile) {
    return (
      <SidebarGroup role="group" aria-labelledby={PLANNED_LABEL_ID} className="gap-0.5 touch:gap-1">
        <SidebarGroupLabel id={PLANNED_LABEL_ID}>To be developed</SidebarGroupLabel>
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
                  {PLANNED.length}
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

/** A project with one page: a plain link, with its colour on its icon. */
function SingleLink({ app, pathname }: { app: AppModule; pathname: string }) {
  const [only] = app.pages
  return only ? (
    <MenuLink
      item={only}
      pathname={pathname}
      iconClassName={app.tone ? TONE_CLASSES[app.tone].icon : undefined}
    />
  ) : null
}

/**
 * The left menu: Home, the projects with one page as plain links (Reporting first, PLAN-V31 choice
 * 24), then one dropdown per project with its own pages (from src/modules.ts), the projects still
 * to be developed (one row that starts closed), and the shared Admin at the bottom, with the
 * signed-in person's name and role under it (PLAN-V13 T1-6). It folds to icons, and each icon
 * keeps a tooltip with the page name. A page shows as selected while you are on it or inside it.
 * A page may show a count at the end of its row, like Call logs' calls to confirm (PLAN-V17 T3-7,
 * `NavItem.count`). Only the projects this person may use are drawn, so a count is asked for only
 * by someone who sees its project.
 *
 * Every row is the same distance from the next: 2px with a mouse, 4px on touch and under 640px
 * (PLAN-V33 T1-1). The gap is bigger only above "To be developed" and above the foot.
 */
export function AppSidebar() {
  const { pathname } = useLocation()
  const modules = useVisibleModules()
  const showAdmin = useIsPlatformAdmin()
  // A project with one page is a plain link beside Home, not a dropdown (PLAN-V10 B1): above it
  // when it asks to be (`aboveHome`; none does since PLAN-V31), else under it.
  const single = modules.filter((app) => app.pages.length === 1)
  const above = single.filter((app) => app.aboveHome === true)
  const below = single.filter((app) => app.aboveHome !== true)
  const grouped = modules.filter((app) => app.pages.length !== 1)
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
                {above.map((app) => (
                  <SingleLink key={app.id} app={app} pathname={pathname} />
                ))}
                <MenuLink item={HOME} pathname={pathname} />
                {below.map((app) => (
                  <SingleLink key={app.id} app={app} pathname={pathname} />
                ))}
              </SidebarMenu>
              {grouped.map((app) => (
                <ModuleGroup key={app.id} app={app} pathname={pathname} />
              ))}
            </SidebarGroupContent>
          </SidebarGroup>
          {PLANNED.length > 0 ? <PlannedGroup pathname={pathname} /> : null}
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border">
          <SidebarMenu>
            {showAdmin ? <MenuLink item={ADMIN} pathname={pathname} /> : null}
            <SidebarAccount />
          </SidebarMenu>
        </SidebarFooter>
      </GlassMenu>
      <SidebarRail />
    </Sidebar>
  )
}
