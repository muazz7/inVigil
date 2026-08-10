# ADR 0002 — Database schema designed without the companion specification

- **Status:** accepted
- **Date:** 2026-08-10
- **Phase:** P0-04

## Context

The development plan repeatedly defers to a companion document, _Invigil —
System Design & Engineering Specification v1.0_: the schema is "spec §12", the
REST surface is "spec §13", pre-flight is "spec §8.6", the integrity features
are "spec §10.2", the red-team scenarios are "spec §22.3".

That document is not in the repository. Phase 0 cannot wait for it — P0-03 and
P0-04 are what every later phase compiles against.

## Decision

Design the schema and the REST surface from what the development plan itself
states, and treat the result as provisional until the specification is
available.

Specifically, the following were inferred rather than read:

| Area                                                                                   | Inferred from                                                                                                     |
| -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Entity set and relations                                                               | the task descriptions in §5–§9 and the report sections in §2.2                                                    |
| `session_events` monthly partitioning                                                  | stated directly in P0-04                                                                                          |
| Event classes (violation / telemetry / infrastructure / lifecycle / progress / stream) | the §2.1 tables and the rule that connection loss is never a violation                                            |
| Which events become Postgres rows                                                      | P3-13: "edit deltas stay in the blob; only summaries hit Postgres"                                                |
| Pre-flight check ids                                                                   | the §8.6 items named in P3-08                                                                                     |
| Integrity weights and bands                                                            | §2.2 section 8 and the P4-07 flag examples                                                                        |
| REST paths                                                                             | the two endpoints named explicitly (`POST /api/v1/executions`, `POST /sessions/:id/start`), extended consistently |

## Alternatives rejected

- **Wait for the specification.** Blocks the whole project on a document that
  may not arrive; the plan explicitly wants P0-03 done on day two.
- **Build a minimal schema and grow it.** Rejected because the event catalogue
  is exactly the thing the plan says must be complete in Phase 0, and a
  half-catalogue would silently drift.

## Consequences

- When the specification appears, §12 and §13 must be diffed against
  `packages/db/prisma/schema.prisma` and `packages/protocol/`. Differences are
  fixed in a single coordinated PR, with a `CHANGELOG.md` entry in the protocol
  package.
- Until then, treat field names in the schema as settled but not sacred;
  treat the **event type strings** as already permanent, because stored data
  will start depending on them the moment Phase 3 lands.
