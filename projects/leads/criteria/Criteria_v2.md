# Company criteria, version 2

**Draft.** Levi to confirm. Last updated 2026-12-06 (the research notes the ABN a company's own website shows, for ABN Lookup, [PLAN-V34](../../../plan/PLAN-V34.md) T6-2, TBC; five more research facts, for the lead card only, T6-1, TBC; before that, the words Australian news uses, a month-words switch and ten more industries, PLAN-V34 T2-2 and T2-3, TBC with Levi, L2; before that, 4 Dec, Core Signal switched on by Al-khair, before Levi's answer on its cost: `size.growth_sources` and `trigger_sources` list it, TBC with Levi, L1 and L5; before that, 2 Dec, the final review's fixes: a web page can't fake a sign from Core Signal, and a company that may be in HubSpot isn't sent to it; before that Core Signal as a trigger, its new signs and the shrinking dampener, built but off, [PLAN-V30](../../../plan/PLAN-V30.md) T2-2 and T2-4; before that Core Signal's headcount history, built but off, [PLAN-V29](../../../plan/PLAN-V29.md) T2-3; how far back an automatic run looks, Levi's top industries and open roles, T2-1 and T2-2; past the lead stage, competitors and growth first, T1-1 to T1-3; before that Levi's 9 Nov changes, [PLAN-V11](../../../plan/PLAN-V11.md), and the lead card's Why now, [PLAN-V12](../../../plan/PLAN-V12.md)). The engine now follows this version. It was built following [PLAN-V2.md](../../../plan/PLAN-V2.md), and [version 1](Criteria_v1.md) is the old one. Every number here is still **TBC** until Levi confirms it, and the engine reads them from `criteria.yaml`, so a change from Levi is an edit to that file.

These rules decide which companies the research agent looks for, **before anyone calls them**. Everything new in this version is **TBC** (to be confirmed) until Levi checks it.

Version 2 adds these sources to version 1:
- **Target Customer Profile** ([PDF](../../../documents/lead-finder-docs/Contour_Target_Customer_Profile.pdf)). A working draft from October 2026, for leadership review. Its industry tiers, 75-staff hint and score still need leadership approval.
- **Levi's brief for the tool** ([AI Research tool prompts](../../../documents/lead-finder-docs/AI%20Research%20tool%20prompts.xlsx)).
- **Daily Meeting, 27 Oct 2026** ([minutes](../../../minutes%20of%20meeting/Daily%20Meeting%20-%202026_10_28%2007_15%20PST%20-%20Notes%20by%20Gemini.pdf)). These are Gemini's summary, so when they disagree with a written document, the document wins.
- **Levi's email, 29 Oct 2026.** A small company that will soon grow into the size range still counts. His example is Southern Launch in Adelaide.
- **Contour's Gold customers.** Levi sent 23 current customers from HubSpot on 29 Oct. The list has contact names, so it isn't saved in the repo. Section 11 has what it shows.

The revised deal criteria Word file has the same 11 rules as [DEAL.md](DEAL.md).

A company needs two things: it **fits** (section 2), and it **needs an office change** (section 4). The score (section 6) decides how high it ranks. Contour helps companies make better workplace decisions as they go through significant business change.

## 1. What changed from version 1

| # | Rule | Version 1 | Version 2 (all TBC) |
|---|---|---|---|
| 1 | Staff | 100 to 600 staff in that city, used when the office size isn't known | A hint, not a Drop: 75+ office staff (Profile) or 100+ in one office (brief), and 50+ since 9 Nov (below). More than one office is a plus. A small company that will soon grow into range counts (Levi's email). |
| 2 | Industry | Site-heavy industries get a "check office size" flag | Judge the office, not the industry. A miner's corporate office counts. Industry tiers add points. |
| 3 | Triggers | 4 main, 3 other, 2 weak | New: a new facility with a big office part, a new business unit, an underperforming workplace. A leadership change counts only when strategy changes. |
| 4 | Timing | Within 3 years | Also: a consultant appointed within 18 months |
| 5 | Office age | "Office is due" booster: 6+ years | More than 5 to 8 years at the same address. A move or fitout in the last 3 years lowers the rank. |
| 6 | Score | Our own guessed weights | The Profile's 100-point model, in 6 parts |
| 7 | Results | Pass, Director review, Watch, Drop | Same results, matched to the Profile's 3 stages. Watch goes to sales to build relationships. |

**No change:** the size range, Sydney (still a Director decision), the local team, healthy, the Director sectors, and never-suggest.

An earlier draft of version 2 said Sydney Passes and the tenure is 7 to 8 years. Both came from Gemini's meeting summary. All three written sources say Sydney is case by case, and the brief says 5 to 8 years, so both are corrected here.

### What changed on 9 and 10 Nov

Levi said on 9 Nov that the tool finds too few leads, and some too late: Budget Direct, in his Adelaide run of 6 Nov, had already set up its new office. He gave the green light for these changes (as Al-khair reports). Built on 10 Nov ([PLAN-V11](../../../plan/PLAN-V11.md)). All **TBC**.

| # | Rule | Before 9 Nov | Since 9 Nov |
|---|---|---|---|
| 1 | Staff | 75+ fits, 50 to 74 is a Watch. The HubSpot watchlist starts at 100. | 50+ fits, and the watchlist starts at 50 (section 2). |
| 2 | Two signs | "A merger, where one company has an old office". "A big contract, needing about 100 more office staff". | "A merger or acquisition". "A big contract that means a large increase in office staff" (section 4). |
| 3 | Too late | A move or fitout in the last 3 years lowers the rank. Some searches found offices already opened. | Also, one in the last 12 months makes a lead a Watch, even with a sign. The searches look for plans, not openings (section 4). |
| 4 | Years at the address | 5 of Timing's 15 points | 7 points, and 2 for no recent move (was 4). The lead card says the years first (section 6). |
| 5 | Old office | No such sign | A main sign: 8+ years at the same address with no known office project since. Its own run: "Old offices" on Start a run (section 4). |

### What changed on 30 Nov

Levi said on 23 Nov that many leads came too late. One was about to move into its new head office. Another had "just signed a new lease … plans to move in early 27. So, that's no." Such a company is "probably beyond a lead". His rule: "we want publications about major growth but not where it's yet translated to physical office changes." He also asked for "our top five industries … make sure it picks up every trigger in those industries", like the roles a company hires when its pipeline grows. Built on 30 Nov 2026 ([PLAN-V29](../../../plan/PLAN-V29.md) T1-1 to T1-3, T2-1 and T2-2). All **TBC**.

| # | Rule | Before 30 Nov | Since 30 Nov |
|---|---|---|---|
| 1 | Past the lead stage | A signed lease or an announced move counted as a lease ending, the strongest sign | A company that has picked its next office is a **Drop**, with the reason and its link (section 4) |
| 2 | Looking for space | Only the tenant advisor sign (high), from news or Property Daily | The research's "looking for space" adds a supporting sign of medium strength, never a main one. The tenant advisor sign stays as it was |
| 3 | Discovery | Searched for "office lease signed" and "tenant relocating" | Searches for companies thinking about space. A company whose only news is a signed lease or a move is left out before research, and the run counts it |
| 4 | Property Daily | A future office was a lease ending sign | A future office, a space commitment and a design or fit-out stage mark the company past the lead stage |
| 5 | Competitors | A design or architecture firm could earn the professional services points | Fitout, interior design, workplace design and architecture firms, and commercial builders, are left out as competitors: a **Drop** that says "A competitor: interior design". See [version 3](Criteria_v3.md), section 3 (PLAN-V29 T1-2) |
| 6 | Growth first | Any sign could make a lead Tier A or B | A lead needs a growth sign to be Tier A or B. With only office signs or other news, it is Tier C at most, a **Watch**, and the card says why. The office's limits (9 points) count only beside a growth sign (section 4, PLAN-V29 T1-3) |
| 7 | Sign strengths | Lease ending (or a relocation) very high, 25 points. Merger and fast growth high, 18. Booming industry medium, 10 | Lease ending in 1 to 3 years, no new office chosen: medium, 10. Merger and fast growth very high, 25. Booming industry high, 18 (PLAN-V29 T1-3) |
| 8 | How far back an automatic run looks | 30 days, always (PLAN-V20) | 180 days on a city's first run in 60 days, then 30 days, Levi's "four weeks". The 60 days are our guess. A run a person starts keeps its own choice: 7, 30, 90 or 180 days, 90 at first. The caps don't change. See [version 3](Criteria_v3.md), section 8 |
| 9 | Levi's top 5 industries | One sign, the booming industry, named energy transition, defence and critical minerals | Each industry is one more search request in each place of a run, for companies hiring the roles it hires when it grows: energy transition, defence, critical minerals, engineering and technical services, and technology and telecommunications (L4). Automatic runs search all 5. A run a person starts searches the ones they pick. When they don't all fit the run's search cap, the last ones are left out first, and the feed says so (PLAN-V29 T2-2) |
| 10 | Open roles | Not asked | The research notes how many open roles a company advertises, from its careers page or a public job board, with the link and the date. It changes no result or score yet (PLAN-V29 T2-2) |
| 11 | Headcount history and job ads (Core Signal) | Not read: Signal Hire keeps no history | Built, and **on** since 4 Dec 2026 (Al-khair's word, before Levi's answer on its cost, L5). When on, Core Signal gives a company's headcount now and 12 months ago, and its job ads open, found by its website. The fast growth sign comes when the headcount grew 20% or more in 12 months, or there are 10 or more job ads. It changes nothing today (PLAN-V29 T2-3) |

### What changed on 2 Dec

Al-khair, 2 Dec: Core Signal "is just the trigger … and also as a supplementary to track the growth", with data that helps the team ([PLAN-V30](../../../plan/PLAN-V30.md) choices 14 and 16). Built on 2 Dec 2026, and **on** since 4 Dec 2026 (Al-khair's word, before Levi chooses Core Signal's plan, PLAN-V30 L1). The strengths and numbers are ours, **TBC** with Levi (L5).

| # | Rule | Before 2 Dec | Since 2 Dec |
|---|---|---|---|
| 1 | Core Signal as a trigger | Core Signal only read a company the research had already found | A run's free Core Signal search finds companies in its city: 25 to 300 people on a professional network (the 50 to 600 staff range, halved), in a priority sector, in no excluded industry. The run pays to read the top 10 (140 credits, Al-khair's number, A2). A read whose numbers show fast growth becomes a company found, "Found by Core Signal", with its sign confirmed. One in HubSpot, a lead from the last 30 days, or one a lead showed past the lead stage in the last 18 months is left out before research. Section 4, PLAN-V30 T2-2 |
| 2 | Signs from Core Signal | Core Signal only gave the fast growth sign | Three new signs, added by the code from Core Signal's numbers: hiring for the office itself (job ads for a workplace, facilities or office manager, or property), **high**; a new CEO, COO, CFO, or head of people or property in the last 180 days, **medium**; a new office or city since the month before, **medium**. None is a growth sign. A Series B or later, private equity, an IPO or a debt raise in the last 18 months is the capital raise sign, and "can pay" on the card. A web page can't fake one: if a search or Claude reports one, it is dropped, and Core Signal's site is blocked for Claude (the final review). Section 4, PLAN-V30 T2-4 |
| 3 | Fast growth in Australia | The whole company's headcount | The headcount in Australia, when Core Signal has it now and 12 months before. Growth overseas doesn't need an office here. PLAN-V30 T2-4 |
| 4 | Shrinking | Not checked | A new dampener: the headcount fell 10% or more in 12 months (Australia first). Moderate, so 10 points off, unless a merger or an office consolidation explains it. PLAN-V30 T2-4 |

### What changed on 6 Dec

Al-khair, 6 Dec ([PLAN-V34](../../../plan/PLAN-V34.md) choices 15 to 18): search in the words Australian business news writes, and search more industries. Built on 6 Dec 2026. Only the searches change: how a company is judged and scored stays the same. All **TBC**. The paid test set compares the searches at the laptop (M1).

| # | Rule | Before 6 Dec | Since 6 Dec |
|---|---|---|---|
| 1 | Search words | Some searches used words news rarely writes, like "outgrowing its head office reviewing options", "appoints tenant representative" and "plans to double staff" | The find searches use the words Australian business news writes: "to create 200 jobs", "eyeing a new HQ", "sqm", "under one roof", "hub", "Asia Pacific headquarters", "weighing a move", "shortlisted", "capital raising", "placement", "redevelopment, tenants", "vacant possession" and "fit-out". Each sign still makes one request, so the cost stays the same (choice 15, T2-2) |
| 2 | Month words | Some searches always named the month, like "December 2026" | A switch in the rules, `month_words` in `queries.yaml`, on as before. Off, no search names the month. The paid test set runs both ways (M1), and the better one stays (choice 16, T2-2) |
| 3 | Industries | Levi's top 5 | Levi's 5, then ten more, best first: insurance, super funds and mid-tier finance; professional services and ESG consulting (not legal); AI and data; cyber security; data centres; fintech and payments; clinical research and medtech; shared services and contact centres; major projects, like the 2032 Olympic Games; and mining services and technology (METS). A money cap cuts from the end, so the order matters. The priority sectors don't change: the first six fit sectors already there, and the last four add none until Levi says yes (L2). Their words and roles are our first draft (choice 17, T2-3) |
| 4 | Industries in a run | An automatic run made 13 search requests in each place: 8 main signs and 5 industries | 23 requests, well within the 100 that a US$150 run's search money allows (40% of it, at US$0.60 each), so none is cut. A run whose round leaves it less than US$34.50 cuts the last industries first. A run a person starts (US$20) with all 15 ticked keeps Levi's 5, and its feed says which 10 it left out. No cap changes (choice 18, T2-3) |

**More to show on the lead card.** Al-khair, 6 Dec ([PLAN-V34](../../../plan/PLAN-V34.md) choice 40): the research notes five more facts for the card. Each has a link, a date and a label (confirmed, estimated or guessed), and "Not known" is allowed. They show on the card only: no result or score changes, and the free rejudge gave the same results. Using them in the score is a rule change for later, with Levi. The research keeps its cap (US$2.50) and its 12 searches: it uses one search at most on these, to check ASIC's published notices on the money angle, and notes the rest only from pages it reads anyway. Claude answers them in the second answer form, which stays within the size known to work live (7,653 of the 7,697 characters checked on 17 Nov), so the tender firm and the green rating or goal are one fact each, as choice 40 words them. Built on 6 Dec 2026 (T6-1). All **TBC**.

| # | On the card | What the research notes (the fact's name) |
|---|---|---|
| 1 | Who runs their tender (Who to call) | The firm running its search for space or its fit-out tender, with its role (`tender_firm`): its property agent or tenant advisor, or its project manager, like "Sample Advisory (tenant advisor)". The newest one when notes name more than one. The firm's name and role only, never a person at the firm. A landlord's leasing agent isn't this |
| 2 | When to call (Why call now) | Office space it lists for sublease, where and how much (`sublease`). A return-to-office rule and a merger or takeover are signs the rules already have (`return_to_office`, `merger_or_takeover`) |
| 3 | What to pitch (Size and office) | The building and floors of its current office in that city (`building`). The building's NABERS or Green Star rating, or else the company's own green goal, saying which, like "NABERS Energy 5.5 stars" or "Company goal: net zero by 2030" (`green`). The fit-out's age comes from the last fitout (`last_fitout`) |
| 4 | Can they pay (Facts) | An insolvency or administration notice about the company in the last 3 years (`insolvency_notice`): administrators, liquidators or receivers appointed, a winding up application, or a deed of company arrangement. "No notice" needs ASIC's published notices as its link. The code marks a notice older than 3 years "Not known". The research also notes the company's ABN when a page of its own website shows it, so ABN Lookup reads that number's record first, with years trading, before any search by name (T6-2, choice 41). It is a note, not a fact in the answer form |

### What changed on 8 Dec

Al-khair, 8 Dec ([PLAN-V36](../../../plan/PLAN-V36.md) Part 2, choices 5 to 9 and T2-5): new leads only. Built on 8 Dec 2026, waiting for `merge v36`. How a company is judged and scored stays the same. Rows 6 to 8 change prompts and rules: their paid test set waits for Al-khair's word (**TBC**).

| # | Rule | Before 8 Dec | Since 8 Dec |
|---|---|---|---|
| 1 | HubSpot companies in a Find new leads run | Left out only when worked in the last 12 months; the rest were researched as "quiet" | Every HubSpot company is left out (`hubspot_quiet_months` 0, Admin settings still allows 0 to 60). Choice 5 |
| 2 | A company added to HubSpot since the last copy | Looked new | One live HubSpot search by its website's domain just before its research. A hit is left out. Read only. Choice 6 |
| 3 | Possible matches (maybes) | Shown with the new leads | Still researched, but Results keeps them behind the "In HubSpot" chip until someone clicks "It's new". Choice 7 |
| 4 | Sweeps | Up to 4: the signs, Levi's source groups, by sector group, by area | Up to 8, until the run has its target of new companies: then each priority sector on its own, each place on its own, each industry and press releases. Their words are our first draft (**TBC**). Choice 8 |
| 5 | A HubSpot company left out with fresh news | The news was lost | Each sign from the last 30 days is kept as a note on the company, and Companies shows "New sign". Choice 9 |
| 6 | A company the page puts in a city the run doesn't search | Kept with no city, then researched (a Sydney run listed a Brisbane company on 8 Dec) | Left out at discovery. A place the rules don't list, like a suburb, is still kept. A company no page placed is researched with the city its search was for. T2-5 |
| 7 | Which office a card is about | Melbourne, Adelaide or Perth first, then Sydney or Brisbane | The office in the run's (or the request's) city first, when a note shows one there; then as before. `extract.md`. T2-5 |
| 8 | Kinds Contour leaves out (government, grant-funded not-for-profits, law firms, big banks) | Found, researched, then a Drop at score 0 | Discovery is asked to skip them, as it skips competitors (`discover.md`), and a company whose own website is on gov.au is left out before research (`domains` on the government exclusion). A government-owned corporation is still researched and flagged. T2-5, **TBC** with Levi |

## 2. Does it fit?

Fail any rule → **Drop**. The exceptions are the Director cases in section 5.

| # | Rule | Passes if |
|---|---|---|
| 1 | Size | An office of 1,000 to 6,000 m² in that city. That's a $1.5M to $10M fitout. If the size isn't known, it is worked out from staff at about 10 m² per person, and the staff numbers decide (Levi, 9 Nov, **TBC**): 50+ staff fits; under 50 is a **Drop**, "too small". Until 9 Nov, 75+ fitted and 50 to 74 was a **Watch** with a "check office size" flag. A company that will soon grow into range still passes, whatever its staff today (see below). The HubSpot watchlist also starts at 50 staff. **Open with Levi:** is a 50-staff company a lead when it isn't growing? 50 staff is about 500 m², half the 1,000 m² minimum, a fitout of about $750k against the $1.5M minimum. |
| 2 | City | An office in Melbourne, Adelaide or Perth. Sydney and other cities go to a Director (section 5). |
| 3 | Office | The office matters to how they work: growth, performance, culture, collaboration or talent. Judge the office, not the industry. A miner's or engineering firm's corporate or technical office counts. Warehouses, plants and shops don't. If unsure: a "check office size" flag (**TBC**). |
| 4 | Local team | Local decision makers have real influence over the project, even if the company is owned overseas. Red flag example from the brief: "the whole team is in Singapore" (**TBC**). |
| 5 | Healthy | Not in administration, and not cutting staff fast (**TBC**) |

**Growing into the range (TBC).** A company below the size can still fit if it will soon need an office in range. The signs are big funding or a big announcement, plus a plan to hire. Judge the office it will need, not the one it has now. Example from Levi (29 Oct): Southern Launch in Adelaide had 30 to 40 staff when Contour first spoke to them. After big funding, it needed an office for 150 staff, about 1,500 m². How soon it must reach the range is **TBC**.

**Where staff numbers come from (TBC).** Try these in order:
1. **HubSpot.** Levi showed that HubSpot holds office size, lease expiry and a manual headcount per city. Check whether our export has them.
2. **A headcount tool.** Signal Hire, which Al-khair will test with an account from Levi. Lusha and Apollo were also named. All three are on the engine's blocked list, because they sell personal contact data, so we propose using them for company headcount numbers only.
3. **LinkedIn.** Its number is about half the real staff, so we double it.
4. **The AI's web research.**

The first source with a number is the one the tool uses. The other numbers stay on the lead card, and numbers more than 2 times apart raise a flag for a person to check (PLAN-V4, **TBC** with Levi). The same idea applies to a company's name, website and industry, its offices and its decision makers: Signal Hire first, then the web research.

Scraping LinkedIn directly risks IP bans (27 Oct meeting).

## 3. Industry tiers

New, from the Profile, and **TBC** with leadership. A tier adds points to the score (section 6). It never decides fit.

- **Tier 1:** energy and infrastructure, mining and resources corporate or technical offices, technology and telecommunications, and engineering and technical professional services.
- **Tier 2:** defence and advanced manufacturing, life sciences and medtech corporate workplaces, selected financial and corporate services, and other corporate professional services.

## 4. Does it need an office change?

It needs at least one trigger: a sign of an office change. No trigger yet → **Watch**.

| Group | Triggers |
|---|---|
| Main | Lease ending in 1 to 3 years, no new office chosen (since 30 Nov: no longer "or a relocation", which is now the move stage). A merger or acquisition: even when one company has an old office, a merger can still lead to a move (Levi, 9 Nov). A big new contract or project award that means a large increase in office staff (Levi, 9 Nov: "about 100 more" was too specific). Fast or planned headcount growth, like many job ads, big funding or growth news. **New to Australia:** an overseas company opening its first or a much bigger office in an Australian city (Levi, 5 Nov). **Growing with a booming industry**, like the energy transition, defence or critical minerals (Levi, 2 Nov). Both new ones are **TBC** as main signs. **An old office:** at the same address for 8 or more years, with no known office project in that time (Levi, 9 Nov, **TBC**). |
| Other | Merging offices. Return to office. A restructure. A **new business unit**. A **leadership change that changes direction or strategy** (moved up from Weak). A **new engineering, project or manufacturing facility with a big office part**. An **underperforming workplace**, or a major business or industry change. |
| Weak | Culture change. Pressure on talent, client experience or productivity, like a hiring push. **A rival of a booming company** (see below). |

**Timing**
- The project is likely within 3 years, and a consultant is appointed within 18 months (Profile and [DEAL.md](DEAL.md)).
- A lease ending 1 to 3 years out is the best timing (**TBC**).
- An event like a merger counts for 12 months (**TBC**).

Levi's brief gives an example website for mergers and acquisitions, but the link is missing.

**New to Australia (TBC).** Its size is the staff or office it announces here, judged like a growing company: today's headcount here is near zero, so the size rule alone would drop it. It still needs a named Australian city (30 Oct decision). With no city named yet, it goes to a Director.

**Booming industries (TBC).** Each industry is one search in `queries.yaml`, so adding one is one line. Which kinds of mining is for Levi.

**Rivals of a booming company (TBC).** When a lead in a tier 1 or tier 2 industry is a Pass or a Director review, one cheap web search names up to 5 Australian rivals with an office in the same city. The next run for that city researches up to 5 of them, with the weak sign, so real news still ranks first. Whether rivals with no news of their own are wanted is for Levi.

**An old office (Levi, 9 Nov, TBC).** A company 8 or more years at the same address, with no move or fitout known since it moved in, has a main sign of its own. The tool adds it from the office dates (the research, or HubSpot's move-in year), never from a search, so a company found with no news can still pass. Real news still ranks first. It is the sign of the second search Levi asked for (right size and industry, 8+ years at the same address): the "Old offices" run on Start a run. Open with Levi: the 8 years, and whether an old office alone is a Pass or a Director review.

**Plans, not openings (Levi, 9 Nov).** The discovery searches look for companies that plan to move, open, expand or grow, like "plans to open Australian office" or "plans to double staff". They skip news of an office that is already open: that company has probably chosen its fitout.

**Just moved: a Watch (Levi, 9 Nov, TBC).** A company that moved or fitted out in the last 12 months is a **Watch**, even with a sign: it has probably just set up its office, so it isn't in the market yet. Example: Budget Direct, found in Levi's Adelaide run of 6 Nov, had already opened its new office. News that an office has already opened counts as the move-in date. A Drop stays a Drop. A move or fitout in the last 3 years still lowers the rank (section 6). The 12 months is our guess.

**Past the lead stage (Levi, 23 Nov, TBC).** The research says how far a company has got with its next office, with the date and the link. The stages are: no change in view, thinking about it, looking for space (in the market), committed, under way, moved, or not known.
- **Committed** (a lease signed, a space committed, a new office announced) and **under way** (design or fitout started) are past the lead stage. The lead is a **Drop**, with its reason and source, like "Past the lead stage: signed a lease at 1 Sample Street (March 2026)". A person can override it, as with an exclusion.
- The setting `move_stage.past_stage` can make it a **Watch** instead. Levi chooses (L1).
- **Looking for space**, with nothing chosen, adds a supporting sign of medium strength. It is never a main sign.
- **Moved** keeps the just-moved rules above: a Watch for 12 months, then the fitout dampener.
- **Our readings (TBC):** news of a signed lease older than 18 months doesn't count, unless the move is still to come. That is the same age limit as a sign. News about the office the company has moved into since doesn't count either.
- **Only the lead's city (TBC, L1):** a stage counts only for the office in the lead's city, as with Property Daily's records. A lease signed in Sydney doesn't make a Melbourne lead past the lead stage. The research is asked about that city, and the code leaves out a stage whose note names only other cities. Whether another city's office should count is for Levi.
- **Before research:** discovery says when a company's only news is a signed lease or a move. Such a company is left out before research, so it costs nothing and takes no place in the run's target. The run counts it, and also counts the companies the research still finds past the lead stage ("Left out after research: 2, past the lead stage").
- **Property Daily:** a future office, a space commitment (SC), a design tender (DT), design and documentation (DD) or a fit-out tender (FT) marks a company past the lead stage. So does a fitout given to a firm in the last 18 months. An older fitout is the last fitout, as before. Relocation planning (REL) should mark it as looking for space, but a record can't hold the category yet (**TBC**).

**Growth first (Levi, 23 Nov, TBC).** A lead needs a growth sign to be Tier A or B. The growth signs are hiring or headcount growth, a merger or takeover, a big new contract, new to Australia, a capital raise, and growth in a booming industry.
- With only office signs (a lease ending, an old office, a tenant advisor, looking for space) or other news, a lead is Tier C at most, a **Watch**. Its score stays, and the card says why, like "Tier C at most, a score of 66 with no growth sign yet (like hiring, a merger or a big contract): watch for one".
- The office's limits (8+ years at the address, or a lease ending within 3 years) earn their 9 points only beside a growth sign.
- Four strengths moved: a lease ending is medium (was very high), a merger and fast growth are very high (were high), and a booming industry is high (was medium). The points for each strength stay: very high 25, high 18, medium 10, low 4.
- **Our readings (TBC):** a hiring push, a growth list, a new business unit and a new facility aren't growth signs. A tenant advisor is an office sign, and stays high. The strongest sign is still picked by strength, so an old office (very high) beside a big contract (high) earns 25, and the contract 8.
- A planned move with no new office chosen is now the move stage (thinking about it, or looking for space), not a lease ending sign.

**Not researched when tiny.** Before any paid search, HubSpot's and Signal Hire's staff numbers are read. When every one is under 50, and the company wasn't found with a growth sign, it is a Drop, "too small", with no Claude request.

## 5. Sent to a Director

These fit and have a trigger, but a Director decides:
- **Large:** over about 600 staff or 6,000 m². It may be a Whale Pipeline project.
- **Just under the minimum:** an office of 800 to 1,000 m². Contour validated a deal at 800 m² (Alvarez & Marsal). **TBC**
- **Other cities:** Sydney, or any city other than Melbourne, Adelaide and Perth. The Profile says "Sydney selectively".
- **Sectors:**
  - Government, education and industry-associated consultants.
  - Law firms, especially the biggest.
  - Premium banking and financial services.
  - Real estate agencies and standard not-for-profits.
  - Hospitals and direct healthcare providers.

  This is "not a blanket ban" (Profile). A Director needs a compelling reason and a strong chance of winning (deal criteria). Shakespeare Financial and Alvarez & Marsal are live deals.

## 6. Score

New, from the Profile, and **TBC** with leadership. It replaces the boosters and our own weights from version 1. The score ranks companies. It never overrides a Drop or a NO GO.

| Part | Points | What the tool looks at | Can the tool see it? |
|---|---|---|---|
| Business or property trigger | 25 | Trigger group, how strong the source is, and Property Daily moves (scored highest, but off in the engine for now) | Yes |
| Project size | 20 | Office m², staff as a hint, or the office it will need after planned growth | Yes |
| Timing | 15 | Lease end, how recent the trigger is, years at the address (more than 5 to 8), no move or fitout in the last 3 years | Yes |
| Decision-maker access | 15 | Contact role found, a contact already in HubSpot, a link to a current customer | Partly |
| Integrated strategic fit | 15 | Talks about culture, hybrid work or green ratings (NABERS, Green Star). Hires firms directly. Industry tier (**TBC**). | Partly |
| Competitive opportunity | 10 | Not in a competitor's case studies from the last 5 years. No known fitout contractor relationship. | Partly |

**Timing (Levi, 9 Nov, TBC).** Levi asked to check how long a company has been at its office once it shows a sign. So of Timing's 15 points: up to 6 for how recent the trigger is (or a lease ending 1 to 3 years out), 7 for more than 5 years at the same address (was 5), and 2 for no move or fitout in the last 3 years (was 4, because a move in the last 12 months now makes a lead a Watch, section 4). The lead card's Overview starts with the office line, like "At this address since 2017 (9 years)".

**What the score means (Profile):** 75 to 100 means research first. 50 to 74 means investigate. Under 50 means nurture.

**Our proposal (TBC):** the tool can only partly see 40 of the 100 points. So it shows the points it could check, and marks the rest "not known yet", like "48 of 60 checked". Sales fills in the rest after the first call.

"Can pay" (profitable, growing or recently raised money) has no part in this model. We propose using it only to break ties (**TBC**).

## 7. Never suggest

- Companies already sent.
- Companies with an open deal or an active project in HubSpot.
- In a Find new leads run, any company already in HubSpot (since 8 Dec, PLAN-V36 choice 5).
- Companies whose deal was dissolved in the last 12 months, unless a new trigger appears. The 12 months is a guess (**TBC**).
- Companies on a do-not-contact list.

**Not used:** how often Contour has contacted a company. Levi said on 23 Oct that it doesn't predict projects.

## 8. Results and stages

| Result | When | Stage in the Profile | Next step |
|---|---|---|---|
| **Pass** | Fits and has a trigger | Active prospect | Sales looks into the need and access |
| **Director review** | Fits and has a trigger, but is on the Director list | Active prospect | A Director decides |
| **Watch** | Fits, but no trigger yet, or it moved or fitted out in the last 12 months (section 4) | Target account | Re-checked by the tool. Sales builds a relationship (**TBC**: for example, a monthly list). |
| **Drop** | Fails a fit rule, or is past the lead stage (section 4) | Not a target | None |

The third stage, **qualified deal**, comes after sales meets the client and checks the [deal criteria](DEAL.md). The tool doesn't decide it.

## 9. What the lead card shows

These are not rules. This is what sales sees. Levi said decision makers and talking points would be beneficial (27 Oct).
- **Result and score:** the result, the score with each part, and the facts with source links.
- **Contact role:** who to call first, like Head of Property or COO.
- **Decision makers (new, TBC):** up to 3 leaders by name and job title, like the CFO or the head of property, best first. Only from public pages the research read (the company's site, annual report, ASX or news), each with its link and date. Never from LinkedIn, and never an email or phone number. People change jobs, so the card says to check before calling. Built on 30 Oct (branch `decision-makers`). Whether Contour keeps names is **TBC** with Levi (question 17).
- **Talking points (new, TBC):** 2 or 3 short points tied to the trigger. Example: "Lease ends March 2028". Today the card has one opening line.
- **Office history (new, TBC):** years at the current address, and the last move or fitout date.
- **Links (new, TBC):** past design and fitout contractors, and links to current customers, if known.
- **Why now (new, 10 Nov, TBC):** a short reason to call, first on the card ([PLAN-V12](../../../plan/PLAN-V12.md)). Claude writes why this company and why now, what likely happens next, and 1 or 2 questions for the call. Code writes the rest from the facts: when they might move, how big the job is, what is missing, and how sure we are (High, Medium or Low). It never changes the result or the score.
  - **The lease guess:** with no lease end in the sources, the card guesses one as the move-in year plus **5 to 7 years** (`office_age.lease_guess_years`, **TBC**). Example: moved in 2022, so a lease may end 2027 to 2029. It is always marked "estimated". Leases also run 10 years, or have options, so the guess is often wrong.
  - **A thin lead:** Low means the best sign is only guessed, the size isn't known, or both are only estimated. The card says to check the sources before calling. The lead isn't dropped.
  - It costs one short Claude request per lead that isn't a Drop: about US$0.04 to US$0.08 (**TBC**). It is off until Al-khair switches it on.
- **More to show (new, 6 Dec, TBC):** who runs their tender, space listed for sublease, the building and floors, a green rating or goal, and an insolvency notice in the last 3 years. Each has its link, date and label, or says "Not known" ([PLAN-V34](../../../plan/PLAN-V34.md) choice 40, and section 1's 6 Dec table). Firms and places only: never a person at the tender firm, an email or a phone number. It changes no result or score.

## 10. What Levi's brief asks the tool to do

| Job | Today |
|---|---|
| 1. Rank current HubSpot companies every month, so none are missed | Partly. The HubSpot watchlist run exists. A monthly ranking is not built, and we planned weekly runs. |
| 2. Check HubSpot addresses and contacts | Not built. It touches contact details and writes to HubSpot, so it needs Levi's OK. |
| 3. Find new companies with triggers | Built: the "Find new leads" run |
| 4. Find companies linked to current customers, to follow up with a reference | Not built. Levi sent 23 Gold customers on 29 Oct (section 11). Check whether that's the full client list. |

The brief also has a **Prep Call** tool and a **Post Call** HubSpot tool, but both tabs are blank. The "Companies by name" run is a start for Prep Call.

## 11. What our current customers show

Levi sent 23 Gold customers from HubSpot on 29 Oct, all Active. They let us check version 2 against real customers. The list has contact names, so only company facts are kept here.

- **Industries match the tiers.** Defence and secure sites: C4i, Fivecast, SRC, Lockheed Martin, Softel. Energy and infrastructure: Horizon Power, Jemena, Engie, Consolidated Power Projects, McConnell Dowell. Life sciences and medtech: UCB, Draeger, 4DMedical, PolyNovo, Mettler-Toledo. Telco: Vocus, TPG. The rest are finance, logistics and professional services. Defence is Tier 2 today, but 5 of the 23 are defence or secure sites.
- **Office size fits.** Where the list gives a size, it's 1,400 to 3,000 m².
- **Some projects were smaller.** Projects were about $0.97M to $3.65M. 4 were under $1.5M: Softel ($1.2M), McConnell Dowell ($1.2M), TPG Perth ($1.37M) and TPG Adelaide ($0.97M).
- **The local office matters.** The head office is often in another city. C4i's head office is in Sydney, but its project was in Melbourne. SRC's is in Canberra, but its work was in Adelaide. This backs the local team rule.
- **Customers come back, and some may be due again.** Mettler-Toledo has been a client for 20 years and Qube for 15. Strategy work led to fitouts at Draeger and Engie. Fivecast took a 5-year lease at the end of 2022, with options, so it may end around late 2027. Bunge's Melbourne lease ends in 2029. Engie may still move.

**Proposal (TBC):** use these 23 as a test set. The tool should rate them as a fit. Their lease and growth news also suits job 1, ranking current HubSpot companies.

### What the 5 Nov size rule says about the 52 leads we have (8 Nov)

Levi asked for 75+ staff, or about 50 if growing (5 Nov). Before this, a small staff count was only a flag, and a flag never stopped a Pass. That's why a company of 28 staff showed as a Pass. `uv run lead-finder rejudge` (free, read only) on the 52 dev leads (since 9 Nov, 50+ fits: the PLAN-V11 Log has the re-judge for each change):

| Company | Staff (worked out) | Was | Now |
|---|---|---|---|
| Acendre | 28 | Pass | Drop, too small |
| Euroz Hartleys Group | 14 | Director review | Drop, too small |
| Razilio | 22 | Director review | Drop, too small |

24 of the 52 change in all. These 3 come from the new size rule. Budget Direct (50) and JOEST Australia (66) were Drops under version 1 and are Watch now. The other 19 change because the HubSpot copy has changed since the leads were saved (for example, an open deal is now on record), not because of a rule.

### What version 2 says about the 16 leads we have (30 Oct)

The engine judged the 16 leads saved in the dev database again with the version 2 rules, using the facts in their cards. It made no new searches and cost nothing (`uv run lead-finder rejudge`). These cards were made under version 1, so version 2 facts like years at the address are missing. Those checks show as "not known yet", and the points are out of the points the tool could check.

**14 of the 16 keep their result.** Two change, and both were Dropped for size only because their size came from staff alone. Under version 2 staff is a hint, so a small count gives a "check office size" flag, not a Drop. Budget Direct goes to Director review, and JOEST Australia goes to Watch. No lead is in the top band yet, 10 are in the middle band (investigate) and 6 are in the bottom band (nurture). A Watch lead can score in the middle band, because it has no trigger but the other parts still earn points. Whether that is right is for Levi (the bands and how they scale are **TBC**).

| Company | Version 1 | Version 2 | Points | Band | What changed |
|---|---|---|---|---|---|
| Budget Direct | Drop | Director review | 31 of 77 | Nurture | Size: not met to check |
| Acciona | Watch | Watch | 31 of 57 | Investigate | |
| CPB Contractors | Watch | Watch | 31 of 57 | Investigate | |
| Cooper & Oxley | Watch | Watch | 5 of 57 | Nurture | |
| JOEST Australia | Drop | Watch | 5 of 77 | Nurture | Size: not met to check |
| KBR | Director review | Director review | 31 of 57 | Investigate | |
| Perenti | Watch | Watch | 15 of 57 | Nurture | |
| SMEC Australia | Watch | Watch | 31 of 57 | Investigate | |
| UGL | Watch | Watch | 31 of 57 | Investigate | |
| ASC | Watch | Watch | 26 of 57 | Nurture | |
| Canadian Utilities | Watch | Watch | 26 of 57 | Nurture | |
| SMEC | Watch | Watch | 31 of 57 | Investigate | |
| Ausgold Limited | Watch | Watch | 34 of 57 | Investigate | |
| Cygnus Metals Limited | Watch | Watch | 31 of 57 | Investigate | |
| European Lithium Limited | Watch | Watch | 31 of 57 | Investigate | |
| GenusPlus | Watch | Watch | 31 of 57 | Investigate | |

**Not done yet:** the same table for the test set and the 23 Gold customers. That needs real searches, which cost money, and Levi's OK to send the customer names to Claude ([PLAN-V2.md](../../../plan/PLAN-V2.md) step D2).

## 12. Questions for Levi

1. Is the Target Customer Profile approved: the industry tiers and the 100-point score? (Its 75+ staff hint is now 50+, from Levi on 9 Nov.) Should defence move to Tier 1, since 5 of the 23 Gold customers are defence or secure sites?
2. Can you fill in the **Importance** column in the brief? It sets how much each check counts.
3. Should the ranked list be monthly, as the brief says, or weekly?
4. May the tool check and fix HubSpot contacts (job 2)?
5. Can you send the missing items: the ideal project overview, strategy documents (the Profile mentions a Communication Framework draft), and the example website for mergers and acquisitions? Is the list of 23 Gold customers the full client list?

**Open from 9 Nov (PLAN-V11):**
- Is a 50-staff company a lead when it isn't growing? 50 staff is about 500 m², half the 1,000 m² minimum.
- The 12 months for "just moved", the Timing points (7 for the years at the address, 2 for no recent move), and the 8 years for an old office.
- Is an old office alone a Pass, as now, or a Director review?
- May the tool send HubSpot company names to Claude? The watchlist run and the Old offices run wait for it.

**Open from 10 Nov (PLAN-V12, the lead card's Why now):**
- Is 5 to 7 years after the move-in a fair guess for when a lease ends?
- Does Why now help you and the team decide who to call first?

**Open from 30 Nov (PLAN-V29, past the lead stage):**
- Past the lead stage: leave it out (Drop), or keep it as a Watch? (L1)
- Is 18 months right for how old news of a signed lease can be and still count?
- Is a fitout given to a firm in the last 18 months "under way", so past the lead stage?
- Is looking for space a supporting sign of medium strength, never a main one?
- Should a move in another city count? Today only the office in the lead's city does.

**Open from 30 Nov (PLAN-V29, growth first, L3):**
- May a lead with only lease or office news never be Tier A or B? On 15 Nov, version 3 made an old office alone a lead. Since 30 Nov it is Tier C at most.
- Which signs count as growth? We left out a hiring push, a growth list, a new business unit and a new facility.
- Is a tenant advisor an office sign, as now, or a growth sign?
- Beside a growth sign, should an old office (very high) still be the strongest sign, or should the growth sign always lead?

**Open from 30 Nov (PLAN-V29, Core Signal, L5):**
- May we pay for Core Signal? Its smallest plan is US$49 a month for 2,500 credits, about 178 companies (14 credits each). Bigger plans cost more.
- Is fast growth right at 20% more headcount in 12 months, or 10 or more job ads? Your hiring surge was open roles of 25% or more of the local staff, and 10 job ads is a lot for a small company but little for a big one.
- May a company from HubSpot go to Core Signal (only its website)? Today it never does, and nor does a company that may be in HubSpot (an unsure match).

**Open from 6 Dec (PLAN-V34, ten more industries, L2):**
- Should the four new industries be priority sectors: clinical research and medtech; shared services and contact centres; major projects, like the 2032 Olympic Games; and mining services and technology (METS)? Today they are searched, but add no sector points.
- The industry list grew from your top 5 to 15, and automatic runs search all 15. Is the order right? A run short of money leaves out the last ones first.

**Open from 6 Dec (PLAN-V34, more to show on the card):**
- Should any of the five new facts count in the score later? For example, an insolvency notice could make a company unhealthy (a Drop). Space listed for sublease could be a sign of a move, or of too much space. Today they show on the card only.
- Is 3 years right for an insolvency notice to still show? An older one shows as "Not known".
- Who runs their tender: the card names the firm and its role only, since the research names only a company's own leaders. Should it name the person at the firm too? When notes name more than one firm, the newest is kept: is that right?

**Still open:**
- Using a headcount tool for company numbers only.
- Names for decision makers. The engine now notes leaders' names from public pages (section 9). Levi to confirm Contour may keep them.
- Numbers to set: the exact tenure (5 to 8 years), whether the 1,000 m² minimum should be lower (4 customer projects were under $1.5M), and how soon a growing company must reach the size range.
- The questions from version 1 in [LEVI.md](../questions/LEVI.md).

**Answered by the documents:** Sydney stays a Director decision. A "recent" fitout means the last 3 years. A small company that will soon grow into range counts (Levi's email, 29 Oct).

## 13. What stays the same

The HubSpot deal evidence and the map of the 11 deal rules are unchanged. See sections 7 and 8 of [version 1](Criteria_v1.md). The engine's `criteria.yaml` follows this version now (merged 2026-10-30). Levi still has to confirm the numbers.
