# The Contour HQ portfolio film

A 44 second film for Al-khair's portfolio: what the app is, and each of its ten tools in use. It is 1920 by 1080, 60 frames a second, with its own music. The film itself (`PORTFOLIO.mp4`) isn't kept here, because of its size. The first, longer film is in the folder above. This one only reads its files.

Every screen is the real app. The companies, people and numbers are made up. Don't put real client data in it.

## What it shows

One camera flies along one line of light. The app's screens stand on that line. At the end the camera goes straight up, and the line turns out to be Contour's mark.

| From (seconds) | Screen | Words | File in `page/folio/` |
|---|---|---|---|
| 0 | The landscape at night | Contour designs and builds offices. One AI app helps its team find, win and run the work. | `title.js` |
| 4.8 | Home, and the phone | Ten tools. One place. | `find.js` |
| 7.2 | Lead Finder | Finds companies about to move. Every fact has a source. | `find.js` |
| 12.0 | Research | Any company, on one page. | `know.js` |
| 14.4 | Companies | Who to call, and what to say. | `know.js` |
| 16.8 | Assistant | Log a call by talking. | `talk.js` |
| 21.6 | Deals | AI checks every deal. And finds the next step. | `win.js` |
| 25.2 | Strategy meeting | Say it in the meeting. It writes the minutes. | `win.js` |
| 28.8 | Calendar, Finance, Ops, Reporting | Client meetings, booked. Card lines, coded by AI. Every job, in one list. Is the business on track? | `run.js` |
| 33.6 | The whole route from above | From first signal to final handover. | `end.js` |
| 38.4 | The mark, the name, who built it | The AI workspace for office fit-outs. | `end.js` |

## Change something

| To change | Open |
|---|---|
| Words or timing | The scene's file in the table above. `route.js` holds when each stop starts |
| The camera, the light or the ground | `page/folio/cam.js` and `terrain.js`. Then delete `frames/land/`, because the landscape has to be drawn again |
| The app's screens | `pages.tar.xz` (six pages) and `../snap.tar.xz` (the rest): saved copies of the app's pages |
| The music and the effects | `audio/music.py` and `audio/fx.py`. Each effect has its moment in seconds |

After a change to words or timing, delete `speed.txt` and the changed pictures in `frames/final/` (a second is 60 pictures), then run `./make.sh` again.

To look at a few moments first: run `./unpack.sh`, start the small server (`python3 -m http.server 8090 --directory comp &`), then `node look.js look 3 8.9 20.6 43.5`. It writes one sheet, `test/look.png`. The ground shows only where it has been drawn.

## Draw it again

1. Install the tools listed in the [first film's README](../README.md).
2. Run `./make.sh`. It writes `PORTFOLIO.mp4`. It takes about an hour on 4 cores.
3. Check it: `python3 glitch.py 0 2664` finds missing pictures and one-picture flashes.
4. For the cover picture, start the small server and run `node cover.js`. It writes `PORTFOLIO.jpg`.

The music, sounds, fonts and icons come from the same places as the first film's, listed in its README.
