"""Research (PLAN-V29 Part 3): one saved report for each research of a company, opened from
everywhere. Its own tab on the website (`apps/research/`), its backend here, inside the Companies
project, beside Today, call prep and the owners it uses (choice 1).

- `models.py`: the row, `companies.research_reports`; `store.py` reads and writes it.
- `keys.py`: which company a report is about, and its key (HubSpot id, else domain, else name and
  city).
- `service.py`: the engine (through the core hook, never the Lead Finder itself), starting a
  research, and filling its report when its run ends, even with nobody watching.
- `words.py`: what a person reads.

Who may: the Research tick (`companies.research`), never a Viewer for a start (choice 2).
"""
