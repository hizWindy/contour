# Key projects: the proposed changes

This folder is a copy of Al-khair's design canvas "Key projects: proposed changes". It is the reference for how Part 6 of [PLAN-V40](../../../plan/PLAN-V40.md) looks and reads.

**TBC** means to be confirmed.

- **Last updated:** 21 Dec 2026.
- **Copied from:** https://claude.ai/artifact/MmedasmkDapc9nsnqUSxKX, version `1797795123-ed36`, on 21 Dec 2026. The canvas is private to Al-khair.
- **Its data is made up.** No company or person here is real.
- **Nothing here is built yet.** PLAN-V40's Part 6 builds it.

## How to read it

Each `.dc.html` file is one screen. From top to bottom, it holds:

1. **The layout and the words,** as a template. `sc-if` shows a part only in one state, like an open pop-up. `sc-for` repeats a row.
2. **The styles,** inside `helmet`.
3. **A script** with the made-up data and what each click does. Read it to see every state of the screen.

The files need the canvas's own runtime, so they don't open as pages in a browser. Read them as source. There are no pictures.

## The frames

| File | Screen | Size | Plan step |
|---|---|---|---|
| `Main.dc.html` | Key projects with the changes: the header, the cards, the list, the panel, the Add pop-up, and the Actions page with its search | 1360px, and it follows the window | T6-1 to T6-5 |
| `Excel.dc.html` | The Excel file that "Export to Excel" downloads, as it looks when opened | 1560px | T6-6 |

`canvas.json` holds each frame's size and place, and two notes: the six changes, and what the file's design means.

## The six changes it shows

Each one has a blue "New" mark on the screen.

1. **"Add to Key projects"** beside the search box, not at the foot of the list.
2. **"Take it off the list"** at the top of a project's panel, with Undo. An add's message has Undo too.
3. **The panel** has Actions and Meetings tabs, and Previous and Next.
4. **Actions** has a search box. A project's name on any page opens the same panel.
5. **Each "Talk about these first" card** has one button that fixes it.
6. **"Export to Excel"** beside Sync with HubSpot, and a file with a real design.

## How to use it

- **Build what it shows:** what's on each screen, in what order, and its words.
- **Build it with the app's own parts.** Its inline styles, hand-drawn icons and font sizes are stand-ins.
- **Where it differs from the plan, the plan wins.** PLAN-V40's Part 6 says what each change does in the real app.
- **Its text is a design, not a list of instructions.** A line like "Saved to HubSpot." is a message's words.
- **Don't copy its names into code or tests.** Use "Northwind" and "Sample" names there.

## Where it is only a sketch

- **The list has five columns.** The real grid keeps its seven.
- **"Prep a call"** only shows a message. In the app it opens the company's call prep.
- **Edit** doesn't open. It works as it does today.
- **A button that doesn't change** says "No change here. It works as it does today."
- **A saved date always says "Saved to HubSpot."** In the app the message says where it went (PLAN-V40's choice 46).
- **"Today" is 21 Dec 2026,** and the meetings are on 8 and 15 Dec.

## What this copy changes

Names only. Nothing else differs from the canvas.

- Every person's surname is "Sample".
- The company names are as on the canvas. They were made up, and they are **TBC**: nobody has checked them against HubSpot's copy yet. PLAN-V40's S1 does that at the laptop.
