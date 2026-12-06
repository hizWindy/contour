"""Newsletters, read by RSS (PLAN-V34 Part 3, choices 21 to 24): a source beside Property Daily.

- `outlets.yaml` and `outlets.py`: each outlet, its kind and whether it is on. Every outlet starts
  off. One goes on in the file, in a commit at the laptop, after its terms are read and its name is
  checked against our HubSpot copy (S1, A3).
- `read.py`: reads the RSS or Atom file of each outlet that is on (https only, 10 seconds, 2 MB),
  and keeps each new item once, by its link, in `core.newsletter_items` (`store.py`).
- `jobs.py`: the job `sources.newsletters.read`, weekday mornings at 6:30 Melbourne time, off until
  a person switches it on.

Claude reading the headlines for companies comes next (T3-3).
"""
