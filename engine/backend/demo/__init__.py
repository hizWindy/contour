"""The demo site's own code (PLAN-V39).

The demo site is this backend with `DEMO_MODE=true`: made-up data, stand-ins for Claude, HubSpot
and Outlook, and no call to any outside service. Everything that makes it so lives in this
folder:

- `guard`: the checks before it starts (the settings hold no key, the database is the demo's own
  and carries the demo's mark), and the mark itself.

Live's image leaves this folder out (`.dockerignore`), as it leaves `tests/` out. With `DEMO_MODE`
set where the folder is missing, the backend refuses to start (`core.config`).

`core` and `apps` never import from here at the top of a file. `core.demo` looks this folder up,
and only in demo mode.
"""
