# Testing the mic (PLAN-V24) on live

A hands-on script to try [PLAN-V24](PLAN-V24.md) on https://contourhq.online. It takes about an hour: 35 minutes on the laptop and 25 on an iPhone. Then comes M3 with Levi (part 6). It costs a few cents of AI at most.

**TBC** means to be confirmed.

- **Last updated:** 22 Nov 2026. Live runs `master` `1d7a5ce`.
- **What it covers:** S1's laptop checks, the iPhone half of S2, the clean-up, and M3. S2's model comparison needs its own throwaway test page, which this script doesn't do.
- **Where results go:** PLAN-V24's Log. The laptop goes under S1, the iPhone under S2, and Levi under M3. Write numbers and what happened only. No recordings, and no real company or people names, because the plan goes to GitHub.

## Before you start

- **Sign in as yourself.** A Viewer has no mic.
- **Allow the mic** when the browser asks. It asks again on the new address.
- **Check the profile menu:** "Use V to speak" and "Keep listening" are both on.
- **Start from Home,** so no company is on screen.
- **Tap V** means press it and let go at once. **Hold V** means keep it down while you talk.

**It's safe by design:**
- **"Open …" commands change nothing.** They only move between pages.
- **The test calls use a made-up company, "Northwind Sample".** The laptop's copy of HubSpot's companies has no name with "Northwind" or "Sample" (0 of 13,921, checked 22 Nov). Live's copy and HubSpot's own search weren't checked (**TBC**). So each test call is saved as "Needs a company", and it can't reach HubSpot.
- **Never press Pick company on a test call.** A pick teaches the mic those words for the whole team, and moves the call to To confirm. Remove test calls instead (part 5).
- **A real call goes to HubSpot 5 seconds after "send it".** Undo stops it in that time.
- **The cost:** each spoken command is one Claude Haiku 5.5 call, well under a tenth of a cent. This script has about 45, so under 5 US cents. "send it", "later", "that's all", a company said again and a cough use no AI.

## 1. Laptop, in Chrome (about 20 minutes)

Chrome uses Google's live speech service. The words show as you speak.

**A. One V, several commands**
- [ ] Tap **V**. Expect a soft tone, then "Listening" with moving bars.
- [ ] Say **"Open Call logs."** Expect Call logs to open, and the bar to keep listening.
- [ ] Say **"Go to Meetings."**, then **"Show me Today."** Expect each page to open in turn, with no second V.
- [ ] Say **"That's all."** Expect the tone again, and the bar closes.

**B. A call whose company isn't found**
- [ ] Tap **V**. Say **"Log a call with"**, wait 2 seconds, then say **"Jo from Northwind Sample. We talked about their lease ending next March. Follow up Friday."** Expect one command, not two: a turn that ends on "with" waits 3 seconds.
- [ ] Expect the card to say "We couldn't find 'Northwind Sample'. The call is saved. Say the company again, or pick it." The bar shrinks to a small "Listening" box beside the card, with Stop (V) and "Say the company's name."
- [ ] Say **"Northwind Sample."** Expect "Still no 'Northwind Sample'. Say it again, or pick it later in Call logs."
- [ ] Say **"Send it."** Expect "1 call needs a company first. It stays in Call logs." Nothing goes to HubSpot.
- [ ] Say **"Later."** Expect the card to close, with "Kept in Call logs, under Needs a company." Then say **"Open Call logs."** "Needs a company" sits at the top, with its count. Say **"That's all."**

The words may come out a little different, like "North Wind". That's fine. If the card offers a real company instead, don't pick it. Say "later", and remove the call in part 5.

**C. Pauses, noise and stopping**
- [ ] Tap **V**, then cough or say **"um"** alone. Expect nothing to happen: no "Working it out".
- [ ] Stay quiet for 2 minutes. Expect "Stopped listening after 2 minutes of quiet.", with Start again (V).
- [ ] **Hold V**, say **"Open Companies"**, and let go. Expect one command, then the mic stops.
- [ ] Tap **V**, say **"Open Meetings"**, and tap **V** again at once. Expect Meetings to open, then the mic stops.
- [ ] Tap **V**, start a command, and press **Esc**. Expect the words to be dropped and the mic to stop.

**D. A long call note, with no words lost**
- [ ] **Hold V** and read the note below at a normal pace. It takes about 70 seconds. Let go at the end. While V is held, no pause ends the turn.
- [ ] Expect every word in the card, mainly around the 1-minute mark. That's where Chrome's service ends by itself and the app starts it again. The call saves as "Needs a company" too, so say "later".

> Log a call with Jo from Northwind Sample. We talked for about twenty minutes. They have around three hundred staff over two floors in the city, and their lease ends next March. They haven't decided whether to stay or move. They want to compare a refurbishment with a new fitout. Jo runs operations and is leading this with their finance director. They've spoken to one other company but haven't appointed anyone. They'd like a rough budget range and a few similar projects. The pain points are too few meeting rooms, poor acoustics and a kitchen that's too small. With hybrid work, they may want fewer desks and more space to work together. Next step: send two case studies and book a site visit for the week after next. Follow up Friday.

**E. The mic, other windows and calls (S1)**
- [ ] **A headset:** during a conversation, plug one in, or connect earbuds. Expect "Now using {its name}." and no lost words. Unplug it: expect the same line, back to the laptop's mic.
- [ ] **A mic picked by hand:** in the profile menu, open Check my mic, then Change. Pick a mic that isn't the default. Does a conversation hear it?
- [ ] **Another window in front:** start a conversation, click into another app, and say "Open Call logs". Does it still hear you? (**TBC**)
- [ ] **In a meeting:** join a Teams, Zoom or Google Meet call, muted there. Tap V and say "Open Today". Then try it unmuted, and with a headset. Note what the bar says each time.
- [ ] **A network blip (optional):** turn Wi-Fi off for 3 seconds mid-sentence. Expect "Reconnecting", then the words carry on. Note what happens.

**F. S1's numbers (5 tries each, with a stopwatch)**
- [ ] The seconds from your last word to the final words.
- [ ] In D: any words lost, and where.

## 2. Laptop, in Edge (about 5 minutes)

Edge uses Microsoft's speech service.

- [ ] Do A and B again. Note anything that differs from Chrome.

## 3. Laptop, in Firefox (about 10 minutes)

Firefox has no speech service, so it uses the free model on the device, as an iPhone does. Your voice never leaves the laptop.

- [ ] Open the site and sign in. Leave it for a minute: the model downloads by itself, once. It's about 83 MB, or 96 MB where it uses the graphics chip. If you tap V first, the bar says "Getting voice ready on this computer", with its progress.
- [ ] Do A, B and D. Expect the words a moment after each pause, not word by word.
- [ ] Note the seconds from your last word to the words, 5 tries. The aim is under 1 second (**TBC**).
- [ ] If it's slow, note it for the `WEBGPU_FIRST` call. On this laptop, the graphics chip ran the model about 10 times slower than the CPU (PLAN-V24 A2).

## 4. iPhone (about 25 minutes)

An iPhone uses the model on the device, in Safari and in the installed app. On iOS 26 or later it runs on the phone's graphics chip, because `WEBGPU_FIRST` is on.

- [ ] **Get voice ready, on Wi-Fi:** open the site in Safari, sign in and allow the mic. In the profile menu, tap "Get voice ready". It shows its size, about 96 MB. Note how long it takes to say "Voice is ready on this phone".
- [ ] **Talk:** tap Speak, then do A and B. There's no V to hold on a phone, so avoid long pauses mid-sentence.
- [ ] **Screen and lock:** during a conversation, the screen should stay on (**TBC** on an iPhone). Then lock the phone and open it again. Expect "The mic stopped when you left the page. What you said so far is kept.", with Carry on.
- [ ] **The installed app:** in Safari, tap Share, then Add to Home Screen. Open it from the home screen, and do A and B again. Before this plan, voice failed here without saying why.
- [ ] **Measure four things:**
  - the seconds from your last word to the words (5 tries);
  - 10 real companies from your Companies list, each said as "Open {company}", and how many open the right page;
  - whether 10 minutes of conversation runs without a stop;
  - whether the phone gets hot or slow.

S2's bar is at most 1 name wrong in 10, the words within 1 second of the pause, and 10 minutes without a stop (**TBC**). Comparing the CPU, Moonshine Tiny and Whisper needs S2's throwaway test page.

## 5. Clean up (2 minutes, don't skip)

- [ ] Open **Call logs**. Under "Needs a company" at the top, press **Remove** on each test call. Let the toast close: its Undo brings the call back.
- [ ] If a test call found a real company, it waits in To confirm. Remove it there too, and never send it.
- [ ] Check that the "Needs a company" count is back to what it was before the test.

Why it matters: these calls can't reach HubSpot. But going back to the old version (`b84c3cf`) breaks Call logs while any "Needs a company" call is left (PLAN-V24 M2).

## 6. M3 with Levi, on his own devices

These are his real calls, so "send it" really sends them to HubSpot.

1. Three commands in one V, with "send it" for each card.
2. In a Teams or Zoom meeting, muted there: V works.
3. On his phone, walking, in the installed app if he uses it: Speak, log a call, and the screen stays on.
4. A call naming a company that doesn't exist: it's saved as "Needs a company", and nothing reaches HubSpot. Then remove it.
5. Anything that failed: what the bar said.

**Ask him two things:**
- **W1:** which device and browser he used on 20 Nov, and whether it was the installed app. Also the kind of call (a phone call, Teams, Zoom or HubSpot calling), what the bar said, and which address he used.
- **W2:** with "Keep listening" on, Chrome and Edge send more room sound to Google or Microsoft, not only each command. It stops after 2 minutes of quiet, and nothing reaches HubSpot without "send it". Is that OK, or should "Keep listening" be off by default?

## If something goes wrong

- **Write down** the exact words on screen, the browser and the time in Melbourne. With those, the live log can show what happened.
- **Chrome says "Getting voice ready":** its speech service didn't start within 5 seconds once, and the browser remembers that. To reset it, run `localStorage.removeItem('contour-voice-engine')` in the DevTools console, then reload.
- **"Another app is holding your mic":** mute yourself in Teams or Zoom, then press Try again. On Windows, also turn off "Allow applications to take exclusive control" for the mic in the sound settings.
- **"That's a lot of commands in one minute.":** the limit is 20 a minute. Wait a moment.
- **No mic at all:** check the site's mic permission in the address bar, and that "Use V to speak" is on.

## Results

| Check | Chrome | Edge | Firefox | iPhone Safari | iPhone app |
|---|---|---|---|---|---|
| A. One V, several commands | | | | | |
| B. Saved as "Needs a company" | | | | | |
| D. Long note: words lost | | n/a | | n/a | n/a |
| Seconds to the words (5 tries) | | | | | |
| Names right out of 10 | optional | n/a | n/a | | |
