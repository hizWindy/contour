"""The Dashboards (PLAN-V30 Parts 3 and 4): one tab of modules, each answering one question.

- `modules.py`: the modules, their ticks, questions and order (Overview first). Only built ones.
- `metrics.py`: every KPI (name, meaning, period, how it is counted, target setting, status rule),
  the status words and the answer line's verdict.
- `bd.py`: the BD pipeline (T4-1): its KPIs, the funnel, the side chart and "Do next".
- `facts.py`: the facts a module counts from, as plain data; `store.py` reads our HubSpot copy and
  `gather.py` adds what other projects give through core's hook (`core/dashboard_facts.py`).
- `service.py` and `api.py`: the routes, the star, and the 5-minute memory (`cache.py`).

Everything is counted from our copies and tables: no live HubSpot call, and no Claude request.
"""
