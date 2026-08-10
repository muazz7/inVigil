# Benchmarks

Re-run at every phase gate (§12). A regression blocks the gate.

## Targets

| Metric                                         | Target                          | Source              |
| ---------------------------------------------- | ------------------------------- | ------------------- |
| Run latency, C++ with 3 cases                  | p50 < 900 ms, p95 < 2 s         | M1 exit criterion 3 |
| Warm pool availability under load              | ≥ 80%                           | M1 exit criterion 4 |
| Run p95 measured from the browser              | < 2 s on the dev LAN            | M2 exit criterion 6 |
| Editor input latency with the recorder running | < 16 ms at 4× CPU throttle      | M3 exit criterion 7 |
| Dashboard, 200 simulated sessions              | < 5% CPU, updates within 500 ms | M4 exit criterion 1 |
| Full system                                    | 200 concurrent students         | M5 exit criterion 1 |

## Recorded results

### M0 — Foundations (2026-08-10)

Nothing to benchmark yet; no code path carries load. Recorded for completeness:

| Measurement                                         | Value           |
| --------------------------------------------------- | --------------- |
| `pnpm install` on a warm store                      | ~20 s           |
| Dev stack (`pnpm dev:up`) to all containers healthy | ~15 s           |
| `packages/protocol` test suite                      | 30 tests, 1.7 s |
| API cold start (SWC dev build) to `/healthz` 200    | ~14 s           |

### M1 — Execution engine

_Pending. Must include the Java AppCDS before/after numbers required by P1-05._

### M2 — Exam core

_Pending._
