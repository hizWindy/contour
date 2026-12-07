"""Ops (PLAN-V35 Part 4): one job for each fit-out after its deal is won.

- `tables.py`: `ops.jobs`, `ops.variations`, `ops.job_changes` and `ops.csv_layouts`.
- `rules.py`: the stages, on time or late, over budget and the handover day. Pure code.
- `jobs.py`: the service behind the routes in `api_jobs.py`.
- `from_deals.py`: the daily job that makes a job from each won Sales Pipeline deal.
- `csv_load.py`: the one-time load of the old tool's jobs.
- `dashboard_facts.py`, `today.py`, `picks.py`: what Ops gives Reporting, Today and Finance.
"""
