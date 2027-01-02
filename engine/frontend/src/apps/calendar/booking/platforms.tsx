/**
 * Where an online meeting is held (PLAN-V41 T2-8, choice 21): Microsoft Teams, Zoom or Google Meet,
 * as three cards that are all seen at once, each with its own mark. A radio group, like every
 * choice drawn as cards (`OptionCards`).
 *
 * **Where each mark comes from.** They are drawn here by hand from plain shapes, and none is the
 * maker's own file. The makers' rules for using their icons aren't read yet (S1), so **step M3
 * checks all three** before they go live, or swaps them for the makers' own.
 *
 * - **Microsoft Teams:** a purple tile with a white T.
 * - **Zoom:** a blue tile with a white video camera.
 * - **Google Meet:** a video camera in four blocks of colour, blue, red, yellow and green.
 *
 * The colours are the makers', from memory (`--platform-*` in `styles/tokens.css`). A mark is for
 * the eye only, and the platform's name is always beside it, so nothing depends on it.
 */
import type { ReactNode } from 'react'
import type { OnlineWith } from '@/api/hooks/bookings'
import { OptionCards } from '@/components/motion/option-cards'
import { PLATFORM, PLATFORM_NAMES } from './words'

const TILE = { x: 1, y: 1, width: 18, height: 18, rx: 4 } as const

const SHAPES: Readonly<Record<OnlineWith, ReactNode>> = {
  teams: (
    <>
      <rect {...TILE} fill="var(--platform-teams)" />
      <path d="M5.5 5.75h9v2.2h-3.3v6.8H8.8v-6.8H5.5z" fill="var(--platform-mark)" />
    </>
  ),
  zoom: (
    <>
      <rect {...TILE} fill="var(--platform-zoom)" />
      <rect x="4" y="6.75" width="8" height="6.5" rx="1.75" fill="var(--platform-mark)" />
      <path d="M12.9 9.2 16 7.1v5.8l-3.1-2.1z" fill="var(--platform-mark)" />
    </>
  ),
  meet: (
    <>
      <path d="M5.25 4v3.25H2z" fill="var(--platform-meet-red)" />
      <path d="M2 7.25h3.25v5.5H2z" fill="var(--platform-meet-blue)" />
      <path
        d="M2 12.75h3.25V16H3.25A1.25 1.25 0 0 1 2 14.75z"
        fill="var(--platform-meet-blue)"
        fillOpacity="0.8"
      />
      <path d="M5.25 4h6.5A1.25 1.25 0 0 1 13 5.25v2H5.25z" fill="var(--platform-meet-yellow)" />
      <path d="M5.25 12.75H13v2A1.25 1.25 0 0 1 11.75 16h-6.5z" fill="var(--platform-meet-green)" />
      <path d="M9.9 7.25H13v5.5H9.9z" fill="var(--platform-meet-green)" />
      <path d="M13.6 8.3 18 5.2v9.6l-4.4-3.1z" fill="var(--platform-meet-green)" />
    </>
  ),
}

/** One platform's mark. Its name is always written beside it. */
export function PlatformMark({ platform }: { platform: OnlineWith }) {
  return (
    <svg
      viewBox="0 0 20 20"
      aria-hidden="true"
      focusable="false"
      data-slot="platform-mark"
      data-platform={platform}
      className="size-5 shrink-0"
    >
      {SHAPES[platform]}
    </svg>
  )
}

const PLATFORMS: readonly OnlineWith[] = ['teams', 'zoom', 'meet']

export function PlatformCards({
  value,
  lineOf,
  onChange,
}: {
  /** The one that is picked. Null: none, for a meeting from before platforms. */
  value: OnlineWith | null
  /** What each one's card says about its link. */
  lineOf: (platform: OnlineWith) => string
  onChange: (platform: OnlineWith) => void
}) {
  return (
    <OptionCards
      aria-label={PLATFORM}
      // As in Where, right above it: what has the ring is what is booked (T2-11).
      arrowsPick
      // Three in a row in both booking cards, the Assistant's is the narrower one. One under another
      // on a phone. The second class takes the place of the group's own two columns.
      className="sm:@min-[28rem]:grid-cols-3 sm:@min-[30rem]:grid-cols-3"
      options={PLATFORMS.map((platform) => ({
        value: platform,
        title: PLATFORM_NAMES[platform],
        description: lineOf(platform),
        icon: <PlatformMark platform={platform} />,
      }))}
      value={value}
      onChange={onChange}
    />
  )
}
