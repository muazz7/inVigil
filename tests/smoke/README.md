# Backend smoke test

`p2_smoke.py` drives the whole Phase 2 backend against a **running dev stack**:
authoring → publish gate → session → run → submit → regrade → results. It
compiles and executes real C through the judge queue, so it exercises the
parts unit tests cannot.

This is not a replacement for the Playwright lifecycle spec (P2-14), which
covers the browser. It is the fastest way to tell whether the API and judge
still agree with each other.

## Run it

```bash
pnpm dev:up
pnpm --filter @invigil/db migrate:deploy && pnpm db:seed
pnpm --filter @invigil/api dev      # terminal 2
pnpm --filter @invigil/judge dev    # terminal 3

python tests/smoke/p2_smoke.py
```

Exit code 0 means every assertion passed; the script prints one line per check.

## What it pins down

| Area  | The behaviour it protects                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------- |
| P2-01 | Messy CSV rosters import; bad rows are reported, not silently dropped; existing users are not recreated |
| P2-02 | A new exam starts as `DRAFT`                                                                            |
| P2-05 | An incomplete exam **cannot** be published                                                              |
| P2-04 | A test set the reference solution fails is **refused**, and the failing case is named                   |
| P2-06 | `start` is idempotent — a double-click does not extend the allowance                                    |
| P2-09 | A stale tab cannot overwrite newer work (version conflict)                                              |
| P2-10 | A `run` sees sample cases only                                                                          |
| P1-11 | Back-to-back runs are refused with a friendly error                                                     |
| P2-11 | `submit` runs every case; work after final submit is refused                                            |
| P2-12 | `regrade` reproduces identical scores from stored results                                               |
| P2-13 | `SAMPLE_CASES` visibility does not leak hidden-case output                                              |

## Bugs it has already caught

- BullMQ rejects a `:` in queue names, so the plan's `exec:run` crashed the API
  at boot. Renamed to `exec-run` / `exec-submit`.
- Fastify's pre-handler errors (empty JSON body, oversized payload) were being
  reported as `500 INTERNAL` instead of their real 4xx status, which would have
  made client mistakes look like server faults in alerting.
- The dev `LocalRunner` passed `-std=c17`, which the MinGW GCC 6 many Windows
  developers have rejects outright.
