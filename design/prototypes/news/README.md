# News, the clickable mockup

This is PLAN-V41's T4-1: how the News tab could look, before any of it is built. Open `index.html` in a browser. It needs no server and no internet.

- **Status:** built, waiting for Al-khair's look. Nothing of News is in the app yet. The build starts with `implement v41 news`.
- **Last updated:** 2 Jan 2027.
- **The plan:** [PLAN-V41](../../../plan/PLAN-V41.md), "News: the look and the ground (Part 4)".

## How to look at it

The dark bar at the top is the mockup's own. It isn't part of the app.

- **The list** picks a screen: the front page, the five designs, a project's page, a client story, writing an announcement, the office screen, and a quiet day.
- **Big story A or B** is the first pick. **A** has the photo beside the words. **B** has the photo across the page, with the words under it.
- **Laptop or Phone**, and **Light or Dark.**

Every button does something you can see. A button that would leave News says what it would open.

## What to say after the look

Write the picks in PLAN-V41's Log.

1. Big story A or B?
2. Is a headline of 56px right, or too big?
3. Is News in the right place, under Home?
4. Which of the five designs needs a change?
5. Are the covers with contour lines right, for a story with no photo?

## What is real and what isn't

- **Real:** the colours, the two fonts, the sizes, the buttons, the icons and the contour lines. They are copied from the app (`engine/frontend/src/styles/tokens.css` and `src/auth/contour-lines.ts`).
- **New, for your look:** the big headline, photos, and Navy covers. Today `engine/DESIGN.md` allows none of them. T4-2 writes their rules, from the version you pick.
- **Made up:** every person, company, site, number and date. "Today" is Wednesday 20 January 2027. Nothing is saved or sent.
- **Shown faster:** "Dig deeper" takes 6 seconds here, and about 4 minutes in the app. The mic types ready-made words.

## Pictures, fonts and icons: where each comes from

| What | Where it comes from | Licence |
|---|---|---|
| `photos/finished`, `before`, `table`, `lounge`, `desks`, `city` | Made for this mockup in Blender, from our own shapes. No photo, model or texture of someone else is in them. No real place is shown. | Our own |
| The portrait of "Priya" | Drawn for this mockup, in code. It isn't a real person. | Our own |
| The contour lines | The app's sign-in page, rounded to whole numbers (`lines.js`) | Our own |
| Titillium Web and IBM Plex Serif (`fonts/`) | The same files as the app's | SIL Open Font License 1.1 |
| The icons, in `index.html` | Lucide, as in the app | ISC |

Each picture is there twice: 1,600px wide for a laptop, and 640px wide for a phone.

## The files

- `index.html`: the page and the icons.
- `style.css`: the look. Each size follows the width of the screen that you pick, so the phone view is the real phone layout.
- `script.js`: the screens, the made-up content, and what each button does.
- `lines.js`: the contour lines, as numbers.
- `photos/` and `fonts/`: see the table above.
