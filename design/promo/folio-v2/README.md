# The Contour HQ overview film (portfolio V2)

A 24 second film for Al-khair's portfolio. It is 1920 by 1080, 60 frames a second, with its own music. The film itself (`PORTFOLIO-V2.mp4`) isn't kept here, because of its size.

Contour's app is an in-house tool, not a product for sale. So this film is an overview: what the app is, who it is for and who built it. It doesn't show how each tool works. The other two films are kept as they are: the [44 second one](../folio/README.md) shows each tool, and the [58 second one](../README.md) is the longest.

Every screen is the real app. The companies, people and numbers are made up.

## What it shows

The idea: Contour builds offices, so the app is built like one. Its walls are the app's own screens.

| From (seconds) | Picture | Words |
|---|---|---|
| 0 | An office floor plan, drawn in light | Contour designs and builds offices. |
| 2.4 | The app's Home stands up on the plan, with a phone beside it | This one is an app. |
| 4.8 | The first floor: Companies, Home, Research | AI helps find the work. |
| 7.2 | The second floor: Today, a company, Calendar | AI helps win the work. |
| 9.6 | The third floor: Jobs, Reporting, Minutes | AI helps run the work. |
| 12.0 | The roof lands, and its light runs out over the hills | The whole job, under one roof. |
| 14.4 | The corner of the building, from low down | Built for one team. |
| 16.2 | Straight up. Contour's mark is drawn on the roof | None |
| 19.2 | From above, the roof is the app's icon | The name, "An in-house AI app for Contour Commercial Interiors", who built it, and what it is built with |

## Left out on purpose

- Money: no prices, deal values or costs.
- How the app judges a company or a deal.
- The names of the services it uses. The screens say "CRM", "the ledger" and "Staff data" instead.
- Words that judge the business, like "Not yet" on the report.

`page/v2/prep.js` makes these changes to the saved screens. Check it again if you add a screen.

## Change something

| To change | Open |
|---|---|
| Words, or when they show | `page/v2/main.js`. Then delete the changed pictures in `frames/final/` (a second is 60 pictures) and run `./make.sh` |
| The building, the camera or the timing | `page/v2/scene.js`. Then delete `frames/`, because every picture has to be drawn again |
| The light, the sky or the ground | `page/v2/site.js`. The hills come from `field.py` |
| The floor plan, or the mark on the roof | `page/v2/plan.js` |
| What a screen says | `page/v2/prep.js`. Then delete `comp/v2/tex/` and `frames/` |
| The music and the effects | `audio/music.py` and `audio/fx.py`. Each effect has its moment in seconds |

## Draw it again

1. Install the tools listed in the [first film's README](../README.md).
2. Run `./make.sh`. It writes `PORTFOLIO-V2.mp4`. It takes about half an hour on 4 cores.
3. Check it: `python3 glitch.py 0 1440` finds missing pictures and one-picture flashes.
4. For the cover picture, start the small server (`python3 -m http.server 8091 --directory comp &`) and run `node cover.js`. It writes `PORTFOLIO-V2.jpg`.

It reads the other two films' files, so don't move or rename them. The music, sounds, fonts and icons come from the same places, listed in the first film's README.
