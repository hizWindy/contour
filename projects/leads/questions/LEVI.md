# Questions for Levi

On 23 Oct 2026, Levi asked for the questions and information needed to build the research tool. He asked in the meeting, and again by email.

Written up for Levi on 24 Oct 2026: [SUMMARY.pdf](../../../documents/SUMMARY.pdf) to read, and [QUESTIONS.docx](../../../documents/QUESTIONS.docx) to fill in. SUMMARY.docx is the editable copy of the PDF. This file is the source for the questions. Keep its numbering the same as QUESTIONS.docx.

Last updated 2026-12-06 (PLAN-V34's more to show on the card, choice 40, at the end of "The questions"; before that PLAN-V34's L2, the ten more industries, there too; before that, 2 Dec, the Lead Finder's Core Signal questions from PLAN-V30 at the end of "The questions", and L5's HubSpot question now says an unsure match isn't sent either; before that PLAN-V29's, 30 Nov).

## Summary of our discussion

- Every week, the tool finds companies that **fit** Contour and show **signs of moving**.
- **Fits:** 100 to 600 staff and 1,000 m²+ in Melbourne, Adelaide or Perth, in an industry where the office matters.
- **Signs of moving:** lease ending, merger, big new contract, fast growth. A move is likely within 3 years.
- Claude searches the web and Contour's HubSpot target lists. Levi approves each lead, then HubSpot hands it to a salesperson.

## Claude's view

Searching the web is the easy part. What Claude can't know is what Contour knows. The three most useful things Contour can provide:

1. **Past wins and losses.** What was happening at each company before it called Contour. This teaches the tool what to look for, and lets us test it.
2. **Numbers for the triggers.** For example, how many new jobs counts as "fast growth"? Without numbers, the tool guesses.
3. **Lease data.** Lease endings are the strongest sign, and they're rarely public. Property Daily has them. Levi sent the logins (by 24 Oct). Still to check: what the data includes, and whether its terms let a program read it.

## Access and approvals

Section 1 of QUESTIONS.docx.

| Item | Status |
|---|---|
| HubSpot access to build workflows | Agreed 23 Oct. Not set up yet. Workflows need a Professional plan or higher. Contour's plan is **TBC**. |
| Claude API account, with a monthly spending limit | Not set up yet. The steps for the office are in QUESTIONS.docx. Suggested limit US$300 a month (**TBC**). |
| DigitalOcean account | Al-khair opens it with a Contour email and adds Levi or IT as a team member. Contour reimburses the monthly invoice, about US$15 to $30. Needs Levi's OK. |
| OK to send company data to Claude | Needs Levi's OK. The tool sends company names and public information only. |
| Property Daily logins | Received |

## The questions

**Already answered by the deal criteria, so not asked here:** project size, cities, industries and timing.

**If there's only time for five:** questions 1 to 5.

### Top 5

1. Is there an official company criteria document? You mentioned one on 20 Oct. If not, is the draft in [../criteria/Criteria_v1.md](../criteria/Criteria_v1.md) right? It adds three rules: healthy, office-based, decides locally.
2. What are your 10 to 20 best past projects? For each one: company, city, staff, and what was happening when they first spoke to Contour.
3. Rank the main triggers: lease ending, merger, big contract, fast growth. Which ones led to real projects?
4. What numbers count? For example, how many new jobs is "fast growth"? How big is a "big contract"?
5. Which HubSpot lists should the tool check each week? On 21 Oct we looked at the Melbourne, Adelaide and Perth target lists.

### Company criteria

6. Does 100+ staff mean in that city, or across the whole company?
7. Are the Director-review industries excluded, or reviewed case by case?
8. Is 10 m² per person right for estimating office size?

### Past projects and triggers

9. Which deals were lost or a bad fit, and why?
10. How old can a trigger be and still matter?
11. Which competitors should we watch?

### Running it

12. How many leads a week? Our suggestion is 10 to 20.
13. Who gets which lead: by city, by industry, or taking turns?
14. What is the monthly budget for AI and data tools? Our estimate is about US$115 to $330 a month (**TBC**).

### Can wait

15. What other paid tools does Contour use? For example LinkedIn Sales Navigator or ZoomInfo.
16. What does the team know that isn't written down? A simple spreadsheet is enough.
17. Contacts: name and role only, or email and phone too? What does compliance say?
   - **Answer (2 Nov 2026, Levi to Al-khair):** yes to decision makers: the names and job titles of a company's senior people. Emails and phones are still open (PLAN-V4 Part E).
   - **Built, off (PLAN-V34 Part 5, 6 Dec 2026):** Get email and Get phone on the lead card, on a click, and Save to HubSpot, which makes the person a HubSpot contact linked to the company. They stay off until Levi says yes and Al-khair sets each month's credit cap (A2). Contour keeps no email or phone: one shows on the card until the page closes, and goes to HubSpot only with a save. Work emails and phones are personal information under the Privacy Act, so Levi hears before reps start emailing (L3).
18. Is scraping allowed? Who signs it off?
19. What would success look like after 3 months?

**Dropped:** "What does the Property Daily access include?" Levi sent the logins, so we check this ourselves.

### Lead Finder, from the 23 Nov meeting (PLAN-V29)

Added 30 Nov 2026. These use the plan's numbers (L1 to L11 in [PLAN-V29](../../../plan/PLAN-V29.md)), not QUESTIONS.docx's. Each is **TBC** until Levi answers.

- **L1. Past the lead stage.** A company that has picked its next office (a lease signed, a space committed, a new office announced, a design or fitout started): leave it out (Drop, as now), or keep it as a Watch? It is one setting, `move_stage.past_stage`. Four of our readings go with it:
  - News of a signed lease older than 18 months doesn't count, unless the move is still to come. 18 months is the age limit Levi gave for a sign.
  - A fitout given to a firm in the last 18 months is "under way", so past the lead stage too.
  - A company looking for space, with nothing chosen, gets a supporting sign of medium strength, never a main one.
  - Only its office in the lead's city counts. A lease signed in Sydney leaves a Melbourne lead as it was. Should another city's office count too?
- **L2. Competitors.** Which firms count as competitors, and are left out? Today: fitout and refurbishment firms, interior and workplace designers, architects, and commercial builders that build or fit out offices. Not: a company that only has design in its name, like a design software maker, or a builder of roads, mines or other civil works. They never count as professional services, the priority sector. Is a commercial builder of base buildings a competitor too?
- **L3. Growth first.** May a lead with only lease or office news never be Tier A or B? Today it is Tier C at most, a Watch, until a growth sign comes. The growth signs are hiring or headcount growth, a merger or takeover, a big new contract, new to Australia, a capital raise, and growth in a booming industry. The points moved: a lease ending 10 (was 25), a merger and fast growth 25 (were 18), a booming industry 18 (was 10). The office's limits earn their 9 only beside a growth sign. Our readings go with it:
  - A tenant advisor (an agent appointed to find space) is an office sign, not growth. It stays high (18), so beside a growth sign it still adds.
  - A hiring push, a growth list, a new business unit and a new facility aren't growth signs.
  - The strongest sign is still picked by strength. So an old office (very high) beside a big contract (high) earns 25, and the contract 8. Should the growth sign always lead instead?
  - On 15 Nov, an old office of 8+ years was a lead even without growth. Growth first makes it a Watch on its own. Which holds?
- **L4. Top industries.** Which are your top 5 industries, and which roles does each hire when it grows? Each one adds a search for its companies hiring those roles, in each city of a run. Automatic runs search all 5. Our draft is below. The first three are the booming industries you named on 2 Nov. The last two are our choice: tier 1 in the Target Customer Profile, and they hire as their project pipeline grows.
  - Energy transition: electrical engineers, grid engineers, renewables project managers, approvals specialists.
  - Defence: systems engineers, software engineers, cleared project managers, test engineers.
  - Critical minerals: geologists, metallurgists, mining engineers, process engineers.
  - Engineering and technical services: civil, structural and design engineers, and project managers.
  - Technology and telecommunications: software, data and network engineers, and product managers.
- **L5. Core Signal's cost.** Core Signal tells us a company's headcount 12 months ago and its job ads, which Signal Hire can't. It is built but switched off until you say yes. Its public pages (30 Nov) list plans from US$49 a month for 2,500 credits; reading one company costs 14 credits, so that plan covers about 178 companies a month. A run reads at most 20 new companies, and each is paid for once a month. Three questions go with it:
  - May we pay for it, and which plan?
  - Fast growth: is 20% more headcount in 12 months, or 10 or more job ads, right? Your hiring surge was open roles of 25% or more of the local staff. 10 job ads is a lot for a 60-person company and little for a 2,000-person one.
  - May a company from HubSpot go to Core Signal (its website only)? Today it never does, and nor does a company that may be in HubSpot (an unsure match).

### Lead Finder, Core Signal (PLAN-V30)

Added 2 Dec 2026. These use [PLAN-V30](../../../plan/PLAN-V30.md)'s numbers (L1 and L5). All of it is built but switched off until you agree to Core Signal's plan. Each is **TBC** until Levi answers.

- **L1. Core Signal as a trigger.** Each run would also ask Core Signal for growing companies in its city, and pay to read the top 10 (140 credits). Two runs a week is about 1,120 credits a month (the plan's example), nearly half the smallest plan's 2,500. Two of our readings go with it:
  - It looks for 25 to 300 people on a professional network: your 50 to 600 staff, halved, since such a network lists about half the real staff. The count is the whole company's. So a big company with a mid-size office in your city is left out. Should it look at those too?
  - A company read this month isn't paid for again, and one already in HubSpot or researched in the last 30 days is left out before any research.
- **L5. Core Signal's signs and strengths.** The code would add these from Core Signal's numbers:
  - Hiring for the office itself (job ads for a workplace, facilities or office manager, or property): high, like a tenant advisor.
  - A new CEO or managing director, COO, CFO, or head of people, HR, property, workplace or facilities in the last 180 days: medium.
  - A new office or city since the month before: medium.
  - None of these three is a growth sign, so none makes a lead Tier A or B on its own. Should any be?
  - A capital raise from Core Signal: a Series B or later, private equity, an IPO or a debt raise in the last 18 months. Your section 4 says "a major debt raise, with stated growth plans": Core Signal can't show either, so any debt raise counts. Is that right?
  - Fast growth counts the headcount in Australia when Core Signal has it. Growth overseas doesn't need an office here.
  - Shrinking: 10% fewer people in 12 months takes 10 points off (moderate), unless a merger or an office consolidation explains it. Financial stress from news takes 20. Is 10% the right line, and is it moderate?

### Lead Finder, more industries (PLAN-V34)

Added 6 Dec 2026. These use [PLAN-V34](../../../plan/PLAN-V34.md)'s numbers. Each is **TBC** until Levi answers.

- **L2. Ten more industries.** On 6 Dec, Al-khair added ten industries after your top 5, best first. Each adds one search in each place of a run, for its companies hiring the roles it hires when it grows. Automatic runs search all 15. A run short of money leaves out the last ones first.
  - The ten: insurance, super funds and mid-tier finance; professional services and ESG consulting (not legal); AI and data; cyber security; data centres; fintech and payments; clinical research and medtech; shared services and contact centres; major projects, like the building work for the 2032 Olympic Games; and mining services and technology (METS).
  - The first six fit your priority sectors already: financial and corporate services, professional services, and technology.
  - Should the last four be priority sectors too? Today they are searched, but add no sector points.
  - Is the order right?

### Lead Finder, more to show on the card (PLAN-V34)

Added 6 Dec 2026, from Al-khair's choice 40 in [PLAN-V34](../../../plan/PLAN-V34.md). The research now notes five more facts for the lead card: who runs their tender, space listed for sublease, the building and floors, a green rating or goal, and an insolvency notice in the last 3 years. Each has its link and date, or says "Not known". They change no result or score. Each question is **TBC** until Levi answers.

- Should any of them count in the score later? For example, an insolvency notice could make a company unhealthy (a Drop). Space listed for sublease could be a sign of a move, or of too much space.
- Is 3 years right for an insolvency notice to still show? An older one shows as "Not known".
- Who runs their tender: the card names the firm and its role only, like "Sample Advisory (tenant advisor)", since the research names only a company's own leaders. Should it name the person at the firm too? When notes name more than one firm, the newest is kept: is that right?

## Answers

Add Levi's answers here when QUESTIONS.docx comes back.
