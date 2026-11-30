# Questions for Levi

On 23 Oct 2026, Levi asked for the questions and information needed to build the research tool. He asked in the meeting, and again by email.

Written up for Levi on 24 Oct 2026: [SUMMARY.pdf](../../../documents/SUMMARY.pdf) to read, and [QUESTIONS.docx](../../../documents/QUESTIONS.docx) to fill in. SUMMARY.docx is the editable copy of the PDF. This file is the source for the questions. Keep its numbering the same as QUESTIONS.docx.

Last updated 2026-11-30 (the Lead Finder questions from PLAN-V29 at the end of "The questions").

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
  - May a company from HubSpot go to Core Signal (its website only)? Today it never does.

## Answers

Add Levi's answers here when QUESTIONS.docx comes back.
