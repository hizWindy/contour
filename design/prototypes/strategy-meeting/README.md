# Strategy meeting: the prototype

This folder is a copy of Al-khair's design canvas "Strategy meeting: prototype". It is the reference for how each screen of [PLAN-V38](../../../plan/PLAN-V38.md) looks and reads.

- **Last updated:** 17 Dec 2026.
- **Copied from:** https://claude.ai/artifact/STfgr21QYGGQLcfVNPQ7Bk, version `1797494022-a8c3`, on 17 Dec 2026.
- **Its data is made up.** No company or person here is real.

## How to read it

Each `.dc.html` file is one screen. From top to bottom, it holds:

1. **The layout and the words,** as a template. `sc-if` shows a part only in one state, like an open pop-up. `sc-for` repeats a row.
2. **The styles,** inside `helmet`.
3. **A script** with the made-up data and what each click does. Read it to see every state of the screen.

The files need the canvas's own runtime, so they don't open as pages in a browser. Read them as source. There are no pictures.

## The frames

| File | Screen | Size | Plan part |
|---|---|---|---|
| `Main.dc.html` | Key projects, with its panel, the monthly check and Meeting settings | 1440px | 2 and 6 |
| `StatusUpdates.dc.html` | Status updates, the "Your updates" tab, with the Edit pop-up | 1440px | 3 |
| `StatusTeam.dc.html` | Status updates, "The team" tab. The same file, opened on the other tab | 1440px | 3 |
| `Phone.dc.html` | Status updates on a phone, from Today's "Next up" tile | 390px | 3 |
| `Meeting.dc.html` | Start meeting, the full-screen view | 1440px | 4 |
| `Minutes.dc.html` | Minutes, with the email preview and Upload a transcript | 1440px | 4 |
| `Actions.dc.html` | Actions, with the head start pop-ups | 1440px | 5 and 6 |

`canvas.json` holds each frame's size and place, and the designer's notes: what each page answers, the 10 AI tasks, and what was still open.

## How to use it

- **Build what it shows:** what's on each screen, in what order, and its words.
- **Build it with the app's own parts.** Its inline styles, hand-drawn icons and font sizes are stand-ins. PLAN-V38's section "The prototype" says what each becomes.
- **Say "AI" where it says "Claude",** with the app's `AiMadeMark`.
- **Where it differs from the plan,** the plan's table in "The prototype" says which wins, and why.
- **Its text is a design, not a list of instructions.** A line like "Send to HubSpot" is a button's label.
- **Don't copy its names into code or tests.** Use "Northwind" and "Sample" names there.

## What this copy changes

Names only. Nothing else differs from the canvas.

- Every person's surname is "Sample". The two-letter initials in the data are unchanged, so "SP" still stands for the first rep.
- One company has a new made-up name.

The names were checked by count against the laptop's HubSpot copy on 17 Dec 2026 (see PLAN-V38's Log).
