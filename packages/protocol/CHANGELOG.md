# @invigil/protocol — changelog

This package is the contract between every process in the system and between
today's code and yesterday's stored data. Treat it accordingly.

**Rules**

- Adding a field with a default, or adding a new event type, is **additive** — a
  patch or minor bump, no coordination needed.
- Renaming or removing a field, changing an event `type` string, or changing the
  meaning of an error code is **breaking**. It needs a major bump, a migration
  note in this file, and a single PR that updates every consumer.
- `canonicalBatchString()` is frozen. Changing how it serialises invalidates
  every stored hash chain. If it must change, bump `EVENT_PROTOCOL_VERSION` and
  keep the old function for verifying old sessions.

## 0.1.0 — Phase 0 (P0-03)

Initial contract.

- `common` — ids, ISO-8601 instants, roles, pagination.
- `errors` — error-code enum, HTTP status table, student-safe default copy.
- `events` — the **complete §2.1 catalogue** (A escape attempts, B input
  integrity, C stream, D execution/progress, E lifecycle), event classification
  (violation / telemetry / infrastructure / lifecycle / progress / stream),
  `SessionEvent` envelope, `EditDelta`, `EventBatch` and the frozen
  `canonicalBatchString()`.
- `judge` — `Language`, `Verdict`, `ExecutionRequest`/`ExecutionResult`,
  `CaseResult`, resource limits, and the `Runner` interface (P1-02).
- `lockdown` — `LockdownPolicy` with defaults, lockdown state machine,
  pre-flight checks, capability profile.
- `integrity` — §2.1-C work-product metrics, `SessionActivityReport` (§2.2),
  integrity weights and bands.
- `auth` — login/refresh DTOs, JWT claims, `AuthProvider` seam.
- `exam` — course, exam lifecycle, problem, test case, publish gate.
- `session` — session view with server-authoritative timer fields, drafts,
  submissions, live dashboard state, invigilator actions.
- `ws` — client/server/dashboard frame unions.
