"""ABN Lookup (PLAN-V34 T6-2, choice 41): a company's record on the Australian Business Register.

The ABR's web services are free, with a GUID from the ABR (`ABN_LOOKUP_GUID`, env-only). Without
one, nothing is asked and the lead card says "Not known".

- client.py: the two calls (an ABN's record, and a search by name) and their plain errors.
- numbers.py: pure code: the ABN's checksum, an ABN on the company's own site, a name as two
  names are compared, and a place's state.
- models.py and store.py: the saved answers (`core.abn_lookups`), each used for a month.
- lookup.py: the rule. An ABN from the company's own site comes first. Otherwise a search by
  name, taken only when the name is the same and the state agrees. Anything else is "Not known".
"""
