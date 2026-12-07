"""Finance (PLAN-V35 Parts 2 and 3): claims now, card coding next.

A claim is a request to be paid back for a work cost paid with your own money. Anyone signed in
sends their own; a person with the "Approve claims" tick (`finance.approve`) approves it, sends it
back or marks it paid. The tool pays no one: it marks claims paid and makes a file for the pay run.

How the folder is laid out, so card coding fits beside claims:

- `tables.py`: every table of the `finance` schema.
- One store module a table (`claim_store.py`, `receipt_store.py`, `category_store.py`): the
  database code, and nothing else.
- `claims.py`: the claims' rules (who may do what, and in which state).
- `api.py` joins the routers: `api_claims.py` now, `api_card.py` with Part 3.
- `app.py`: what Finance tells the core (`AppSpec`).

No Claude anywhere in claims, and a receipt never leaves the database except to its claimant and
the approvers.
"""
