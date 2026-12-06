"""Newsletters, read by RSS (PLAN-V34 Part 3, choices 21 to 24): a source beside Property Daily.

- `outlets.yaml` and `outlets.py`: each outlet, its kind and whether it is on. Every outlet starts
  off. One goes on in the file, in a commit at the laptop, after its terms are read and its name is
  checked against our HubSpot copy (S1, A3).
- `read.py`: reads the RSS or Atom file of each outlet that is on (https only, never a private
  address, 10 seconds, 2 MB), and keeps each new item once, by its link, in
  `core.newsletter_items` (`store.py`).
- `find.py` and its prompt `find.md` (T3-3): Claude reads the new headlines, and each company an
  item names becomes a record in `core.property_records` (source `newsletter`). A growth record
  comes into runs while its outlet is on; a property one only tells the research the company is
  past the lead stage, and only in its own city (T3-5).
- `jobs.py`: the job `sources.newsletters.read`, weekday mornings at 6:30 Melbourne time, off until
  a person switches it on. It reads the files, then the headlines.
- `listing.py` (T3-4): Admin's list, each outlet with its last read and its counts for 30 days.
"""
