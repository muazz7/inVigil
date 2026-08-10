# INVIGIL — Development Plan & Implementation Guide

**Build documentation, v1.0 — from empty repository to pilot exam**

| Field          | Value                                                                                                                |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| Product        | **Invigil** — Secure Lab Assessment Platform                                                                         |
| Companion doc  | _Invigil — System Design & Engineering Specification v1.0_ (the **what**; this document is the **how** and **when**) |
| Lead Architect | Mohummad Muaz                                                                                                        |
| Plan horizon   | 14 working weeks to pilot + 2 weeks buffer                                                                           |
| Team assumed   | 3 engineers (see §3)                                                                                                 |
| Status         | Ready for kickoff                                                                                                    |

---

## Table of Contents

0. [How to use this document](#0-how-to-use-this-document)
1. [Timeline at a glance](#1-timeline-at-a-glance)
2. [The Activity Monitoring Charter](#2-the-activity-monitoring-charter) ← _the "monitor and summarise everything" requirement, made concrete_
3. [Team, roles and working agreements](#3-team-roles-and-working-agreements)
4. [Engineering conventions](#4-engineering-conventions)
5. [Phase 0 — Foundations (Week 1)](#5-phase-0--foundations-week-1)
6. [Phase 1 — Execution Engine (Weeks 2–4)](#6-phase-1--execution-engine-weeks-24)
7. [Phase 2 — Exam Core (Weeks 5–7)](#7-phase-2--exam-core-weeks-57)
8. [Phase 3 — Lockdown & Provenance (Weeks 8–10)](#8-phase-3--lockdown--provenance-weeks-810)
9. [Phase 4 — Proctoring, Activity Report & Grading (Weeks 11–12)](#9-phase-4--proctoring-activity-report--grading-weeks-1112)
10. [Phase 5 — Hardening & Pilot (Weeks 13–14)](#10-phase-5--hardening--pilot-weeks-1314)
11. [Phase 6 — Post-pilot backlog](#11-phase-6--post-pilot-backlog)
12. [Cross-cutting workstreams](#12-cross-cutting-workstreams)
13. [Environments & release process](#13-environments--release-process)
14. [Runbooks](#14-runbooks)
15. [Milestones & acceptance gates](#15-milestones--acceptance-gates)
16. [Schedule risk & what to cut](#16-schedule-risk--what-to-cut)
17. [Appendices](#17-appendices)

---

## 0. How to use this document

Every phase is written in the same shape, and you should read them in order:

```
PHASE N
  ├── Goal              one sentence — why this phase exists
  ├── Duration & entry  when it starts, what must be true before it starts
  ├── Tech introduced   the exact libraries/tools that first appear here, with versions
  ├── Work breakdown    numbered steps: N.1, N.2, … each with owner, estimate, dependencies,
  │                     what to build, and how you know it works
  ├── Demo              what you show at the end-of-phase review
  ├── Exit criteria     hard gates — do not start the next phase until all are green
  └── Phase risks       what typically goes wrong here
```

**Task IDs** (`P1-04`, `P3-11`, …) are stable — use them as ticket titles in GitHub Issues/Jira so this document and the tracker stay in sync. Estimates are in **engineer-days (ed)** for a competent mid-level developer, and already include writing tests.

**The golden rule of the ordering:** we build the _boring_ path completely before the _clever_ path. A working compiler and a working exam with **no anti-cheat at all** exists at the end of Week 7. Lockdown and monitoring arrive in Week 8, on top of something that already works. Teams that build the anti-cheat first end up with an impressive demo and no exam platform.

---

## 1. Timeline at a glance

| Week  | Phase          | Headline output                                                    | Gate                                               |
| ----- | -------------- | ------------------------------------------------------------------ | -------------------------------------------------- |
| 1     | P0 Foundations | Repo, CI, Docker Compose, DB schema, auth, shared protocol package | **M0** dev env runs with one command               |
| 2     | P1 Execution   | Worker skeleton, gVisor + isolate, C/C++ images                    |                                                    |
| 3     | P1 Execution   | Python/Java images, BullMQ queues, warm pool, verdicts             |                                                    |
| 4     | P1 Execution   | Hostile-code suite, caching, metrics, `/executions` API            | **M1** code runs safely and fast                   |
| 5     | P2 Exam Core   | Teacher authoring: courses, exams, problems, test cases            |                                                    |
| 6     | P2 Exam Core   | Student workspace: Monaco, drafts, server timer, Run               |                                                    |
| 7     | P2 Exam Core   | Submit, scoring, results, end-to-end exam lifecycle                | **M2** a real exam can be sat (no lockdown)        |
| 8     | P3 Lockdown    | Lockdown kernel: fullscreen, keyboard lock, 5 paste layers, freeze |                                                    |
| 9     | P3 Provenance  | Event bus, recorder, IndexedDB buffer, WS ingest, hash chain       |                                                    |
| 10    | P3 Provenance  | Pre-flight gate, replay player v1, escape-attempt detection        | **M3** every red-team action is blocked or visible |
| 11    | P4 Proctoring  | Live dashboard, invigilator actions, WS fan-out                    |                                                    |
| 12    | P4 Reporting   | **Session Activity Report**, integrity index, exports, audit log   | **M4** teacher can review a session end-to-end     |
| 13    | P5 Hardening   | Load test 200 users, chaos drills, a11y pass, backup/restore drill |                                                    |
| 14    | P5 Pilot       | Lab hardening rollout, dry run, **pilot exam**, retro              | **M5** pilot passed                                |
| 15–16 | Buffer         | Defect burn-down, Phase 6 grooming                                 |                                                    |

**Parallelism.** Weeks 2–4: Engineer A owns the judge; Engineers B/C start P2 authoring UI against a mocked `/executions` endpoint (the protocol package makes this safe). Weeks 8–10: A does provenance backend + replay, B does the lockdown kernel, C finishes P2 debt and starts the dashboard shell.

**If you are working solo,** multiply every estimate by ~1.8 and cut in this order: replay player v2 features → PDF export → variants → SEB. Do not cut the judge security suite (P1-09) or the provenance recorder (P3-06). Realistic solo timeline: **22–24 weeks**.

---

## 2. The Activity Monitoring Charter

> _Requirement: every movement of the student during the exam is monitored, and summarised at the end of the exam session._

This section is the contract for that requirement. Everything listed here must exist by the end of Phase 4. Each row names the event, how it is detected, which phase builds it, and where it surfaces in the final report.

### 2.1 Complete monitored-action catalogue

**A. Escape attempts — "he tried to get out of the exam environment"**

| Action by student                                                 | Detection mechanism                                                                                        | Event emitted                                                                                    | Blockable?                                                                    | Phase |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------- | ----- |
| Presses **F11**                                                   | `keydown` capture-phase; also `fullscreenchange` if it succeeds                                            | `ESCAPE_ATTEMPT{key:"F11"}`                                                                      | ✅ suppressed when Keyboard Lock is active; otherwise logged + freeze on exit | P3    |
| Presses **Esc** to leave fullscreen                               | Keyboard Lock captures `Escape`; long-press (2 s) is the browser's un-removable escape hatch               | `ESCAPE_ATTEMPT{key:"Escape"}` then `FULLSCREEN_EXIT` if it succeeds                             | ⚠️ delayed, not preventable                                                   | P3    |
| **Alt+Tab / Cmd+Tab** to another app                              | `keydown` if Keyboard Lock holds it; otherwise `window.blur`                                               | `ESCAPE_ATTEMPT{key:"Alt+Tab"}` / `WINDOW_BLUR`                                                  | ⚠️ platform-dependent                                                         | P3    |
| **Ctrl+T / Ctrl+N / Ctrl+Shift+N** (new tab / window / incognito) | `keydown` capture (interceptable **only** while Keyboard Lock is active, since these are browser-reserved) | `ESCAPE_ATTEMPT{key:"Ctrl+T"}`                                                                   | ✅ with Keyboard Lock, else the resulting `VISIBILITY_HIDDEN` is logged       | P3    |
| **Ctrl+W** (close tab)                                            | same                                                                                                       | `ESCAPE_ATTEMPT{key:"Ctrl+W"}` + `beforeunload` guard                                            | ⚠️                                                                            | P3    |
| Switches browser **tab**                                          | `visibilitychange` → `document.hidden`                                                                     | `VISIBILITY_HIDDEN` → `VISIBILITY_VISIBLE{away_ms}`                                              | ❌ detect only                                                                | P3    |
| **Minimises** the window                                          | `visibilitychange` + `blur`                                                                                | `WINDOW_BLUR{away_ms}`                                                                           | ❌                                                                            | P3    |
| Clicks a **second monitor / other app**                           | `window.blur` without `visibilitychange` (a distinct fingerprint worth separating)                         | `FOCUS_LOST{kind:"external"}`                                                                    | ❌                                                                            | P3    |
| **Exits fullscreen** by any route                                 | `fullscreenchange` with `fullscreenElement === null`                                                       | `FULLSCREEN_EXIT` → workspace freeze                                                             | ❌ detect + freeze                                                            | P3    |
| Opens **DevTools** (F12, Ctrl+Shift+I/J/C, Ctrl+U)                | `keydown` capture + `debugger`-timing probe + outer/inner size delta                                       | `ESCAPE_ATTEMPT{key:"F12"}`, `DEVTOOLS_SUSPECTED`                                                | ✅ shortcuts; ❌ menu route                                                   | P3    |
| **Right-click** anywhere                                          | `contextmenu` capture                                                                                      | `CONTEXTMENU_BLOCKED{target}`                                                                    | ✅                                                                            | P3    |
| **Refreshes / navigates away** (F5, Ctrl+R, back)                 | `beforeunload` + server-side `SESSION_RESUME` on return                                                    | `NAVIGATION_ATTEMPT`, `SESSION_RESUME{gap_ms}`                                                   | ⚠️ confirm dialog only                                                        | P3    |
| Plugs in a **second screen** mid-exam                             | `ScreenDetails.screenschange`                                                                              | `SCREENS_CHANGED{count}`                                                                         | ❌                                                                            | P3    |
| **Disables JavaScript / kills the recorder**                      | Server-side: heartbeat stops but session is still open                                                     | `TELEMETRY_GAP{ms}` (server-generated)                                                           | ❌ — and this is the loudest possible signal                                  | P3    |
| **Goes idle** (no input ≥ 2 min)                                  | input-activity timer                                                                                       | `IDLE_START` / `IDLE_END{ms}`                                                                    | ❌                                                                            | P3    |
| Loses **network**                                                 | WS close + failed heartbeats, reconciled on reconnect                                                      | `CONNECTION_LOST` / `CONNECTION_RESTORED` (classified as _infrastructure_, never as a violation) | n/a                                                                           | P3    |

**B. Input integrity — "which part did he paste, which part did he type"**

| Action                                                           | Detection                                                                                                  | Event                                           | Phase |
| ---------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | ----- |
| `Ctrl+V` / `Cmd+V` / `Shift+Insert`                              | `keydown` capture                                                                                          | `PASTE_BLOCKED{layer:"key"}`                    | P3    |
| Right-click → Paste, Edit menu → Paste                           | `paste` event capture-phase                                                                                | `PASTE_BLOCKED{layer:"clipboard", len, sha256}` | P3    |
| Drag-and-drop text or a file into the editor                     | `dragover` / `drop` capture                                                                                | `DROP_BLOCKED{len, kind}`                       | P3    |
| Middle-click paste (Linux primary selection)                     | `auxclick`                                                                                                 | `PASTE_BLOCKED{layer:"auxclick"}`               | P3    |
| Any other insertion route (IME, virtual keyboard, `execCommand`) | `beforeinput` where `inputType ∈ {insertFromPaste, insertFromDrop, insertFromYank, insertReplacementText}` | `PASTE_BLOCKED{layer:"beforeinput"}`            | P3    |
| **Autotyper / programmatic injection**                           | model-change delta larger than threshold with too few observed keystrokes                                  | `SYNTHETIC_INSERT{chars, keys_observed}`        | P3    |
| Copying the question text                                        | `copy` / `selectstart` capture                                                                             | `COPY_BLOCKED{scope:"statement"}`               | P3    |
| Normal typing                                                    | `keydown` + `EDIT_DELTA` correlation                                                                       | _(counted, not flagged)_                        | P3    |

**C. Work product — "how much he wrote manually"**

Computed in Phase 4 from the Phase 3 delta stream:

| Metric               | Definition                                                                                                                    |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `manual_chars`       | Σ inserted characters in deltas that had ≥ 1 correlated `keydown` within the preceding 250 ms                                 |
| `synthetic_chars`    | Σ inserted characters with no correlated keystroke (autocomplete, snippets, injection) — reported **separately**, not accused |
| `autocomplete_chars` | subset of the above attributable to a Monaco suggestion accept (we can tag these exactly)                                     |
| `starter_chars`      | characters that came from the teacher's starter code                                                                          |
| `deleted_chars`      | Σ deletions                                                                                                                   |
| `final_chars`        | length of the final submitted source                                                                                          |
| `manual_ratio`       | `manual_chars / (final_chars − starter_chars)` — **the headline number** for "how much he wrote himself"                      |
| `churn_ratio`        | `deleted_chars / manual_chars` — how much he rewrote (high = normal development)                                              |
| `backspace_ratio`    | backspaces ÷ total keystrokes                                                                                                 |
| `typing_rate`        | chars/min, plus the per-minute histogram used for the timeline strip                                                          |
| `longest_burst`      | largest uninterrupted insert run, with its timestamp                                                                          |
| `linearity_index`    | fraction of deltas whose offset ≥ the previous delta's offset                                                                 |

**D. Execution & progress**

`RUN_REQUESTED` / `RUN_RESULT{verdict, cases_passed}` · `SUBMIT_REQUESTED` / `SUBMIT_RESULT` · `LANGUAGE_SWITCHED` · `PROBLEM_SWITCHED` · `DRAFT_SAVED` — these give the report a "how did the solution evolve" narrative (e.g. _3 compile errors, then AC on run 4_), which is itself strong evidence of genuine work.

**E. Session lifecycle**

`PREFLIGHT_RESULT` · `SESSION_START` · `SESSION_RESUME` · `HEARTBEAT` (5 s) · `FREEZE` / `UNFREEZE` · `WARNING_SHOWN` · `INVIGILATOR_ACTION` · `FINAL_SUBMIT` · `SESSION_END`.

### 2.2 The Session Activity Report (the end-of-exam summary)

Built in **P4-06**. One page per student, generated automatically the moment the session closes, visible to the teacher forever and (per policy) to the student.

```
┌────────────────────────────────────────────────────────────────────────────┐
│ 1. HEADER                                                                  │
│    Student · Roll · Exam · Started 10:02:11 · Ended 11:32:11 · Used 89m 58s│
│    Environment: Chrome 141 / Windows 11 · Fullscreen ✅ · KeyLock ✅        │
│    Screens at start: 1 · SEB: no · Accommodations: none                     │
├────────────────────────────────────────────────────────────────────────────┤
│ 2. AT A GLANCE                        (six tiles)                          │
│    Manually typed 94%  │ Paste attempts 3 │ Left the exam window 4×        │
│    Total time away 2m 41s │ Escape-key attempts 7 │ Runs 22 / Submits 3    │
├────────────────────────────────────────────────────────────────────────────┤
│ 3. TIMELINE  (single horizontal axis, whole session)                       │
│    ▁▃▅█▅▃▁ typing-rate sparkline                                           │
│    ▮ away periods (shaded)  ● paste attempt  ▲ fullscreen exit             │
│    ◆ run  ◇ submit  ✕ escape attempt      — click any marker → replay      │
├────────────────────────────────────────────────────────────────────────────┤
│ 4. ESCAPE-ATTEMPT LOG  (every row timestamped, to the second)              │
│    00:12:47  F11 pressed                        blocked (keyboard lock)     │
│    00:12:49  Esc pressed                        blocked                     │
│    00:23:14  Left the exam window               71 s away                   │
│    00:24:26  Ctrl+T (new tab)                   blocked                     │
│    00:41:02  Exited fullscreen                  workspace frozen 8 s        │
│    01:05:33  DevTools shortcut (Ctrl+Shift+I)   blocked                     │
├────────────────────────────────────────────────────────────────────────────┤
│ 5. INPUT INTEGRITY LOG                                                     │
│    00:24:31  Paste blocked  812 chars  sha 7d1e…  (clipboard)              │
│    00:24:39  Paste blocked  812 chars  sha 7d1e…  (beforeinput)  ← same    │
│    01:11:08  Synthetic insert 240 chars, 0 keystrokes observed             │
├────────────────────────────────────────────────────────────────────────────┤
│ 6. WORK PRODUCT (per problem)                                              │
│    P1  manual 96% · 1 842 typed · 310 deleted · churn 17% · linearity 0.62 │
│        4 runs (2 CE, 1 WA, 1 AC) · final: AC 20/20                         │
│    P2  manual 41% · 210 typed · 6 deleted · churn 3% · linearity 0.98  ⚠️  │
├────────────────────────────────────────────────────────────────────────────┤
│ 7. FLAGS IN PLAIN ENGLISH                                                  │
│    ⚠ At 00:23:14 the candidate left the window for 71 s, then typed 412    │
│      characters in 38 s with 2 backspaces (session average 41 chars/38 s,  │
│      11% backspace).  → open replay at 00:23:14                            │
├────────────────────────────────────────────────────────────────────────────┤
│ 8. INTEGRITY INDEX  38 / 100  — band: REVIEW                               │
│    "This is an evidence summary, not a finding of misconduct."             │
│    Weights v3 · chain verified ✅ · reviewed by ______ on ______           │
└────────────────────────────────────────────────────────────────────────────┘
```

Delivery formats: in-app page (interactive, links into replay), PDF for the record, and a cohort CSV. **Rule that never bends:** no section of this report changes a grade by itself.

### 2.3 Traceability

Every row of §2.1 maps to a task ID in Phases 3 and 4, and to an entry in the red-team matrix (P5-03). Before M4 you must be able to point at any row and show: the emitting code, the stored event, the report line, and the test that proves it.

---

## 3. Team, roles and working agreements

| Role                        | Person        | Owns                                                                 | Phase load                  |
| --------------------------- | ------------- | -------------------------------------------------------------------- | --------------------------- |
| **Lead / Architect** (A)    | Mohummad Muaz | Judge subsystem, provenance backend, data model, final call on scope | P1 heavy, P3 backend, P5    |
| **Frontend engineer** (B)   | —             | Next.js app, Monaco integration, lockdown kernel, replay player      | P2, P3 client, P4 dashboard |
| **Full-stack engineer** (C) | —             | NestJS API, authoring, grading, reports, DevOps/CI                   | P0, P2, P4, P5              |

Two-person variant: A takes judge + all backend, B takes all frontend, and the schedule stretches to 18 weeks.

**Working agreements**

- **Weekly cadence:** Monday 30-min planning against this document; Friday 45-min demo + phase-health check. No daily standup for a 3-person team; use a written async check-in.
- **Definition of Ready:** task has an ID from this doc, acceptance criteria, and a named owner.
- **Definition of Done:** merged to `main`, tests green in CI, docs/runbook updated, demoed, and **observable** (log line or metric exists).
- **No task exceeds 3 days.** If it does, split it in the tracker.
- **Spec drift:** if reality contradicts the spec doc, change the spec doc in the same PR. A stale spec is worse than none.

---

## 4. Engineering conventions

| Area                 | Convention                                                                                                                                                                                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language             | TypeScript strict everywhere (`strict: true`, `noUncheckedIndexedAccess`). Judge worker also TS; only the sandbox glue is shell/C.                                                                                                                               |
| Repo                 | pnpm workspaces monorepo, Turborepo for task graph                                                                                                                                                                                                               |
| Branching            | Trunk-based: short-lived `feat/P3-04-paste-layers` branches, squash-merge to `main`, no long-lived develop branch                                                                                                                                                |
| Commits              | Conventional Commits (`feat(judge): warm pool`), referencing the task ID                                                                                                                                                                                         |
| PRs                  | ≤ 400 lines changed where possible; 1 reviewer; CI must be green; template includes "how I tested"                                                                                                                                                               |
| Testing              | Vitest (unit), Supertest (API), Playwright (E2E), k6 (load). **Coverage gate 70% on `packages/protocol`, `apps/judge`, and the integrity feature extractors** — those three are where silent bugs cost grades                                                    |
| Migrations           | Prisma Migrate or node-pg-migrate; forward-only; every migration reversible in staging before prod                                                                                                                                                               |
| Config               | 12-factor env vars validated by Zod at boot; the app refuses to start on a bad config                                                                                                                                                                            |
| Logging              | Pino JSON, one `session_id`/`request_id` correlation field on every line                                                                                                                                                                                         |
| Errors               | Typed error codes shared in `packages/protocol`; the UI never shows a raw stack                                                                                                                                                                                  |
| Time                 | Everything UTC, `timestamptz` in DB, ISO-8601 on the wire; the client clock is display-only                                                                                                                                                                      |
| Secrets              | `.env` files never committed; `.env.example` always current                                                                                                                                                                                                      |
| Versions (pin these) | Node 22 LTS · pnpm 9 · Next.js 15 · React 19 · NestJS 11 · Fastify adapter · PostgreSQL 16 · Redis 7 · BullMQ 5 · Monaco 0.52 via `@monaco-editor/react` 4 · Prisma 6 · Zod 3 · Tailwind 4 · Playwright 1.5x · Docker 27 · gVisor (latest release) · isolate 2.x |

---

## 5. Phase 0 — Foundations (Week 1)

**Goal.** One command starts the whole system locally; the shared contracts that every later phase depends on exist and are typed.

**Entry.** §24 decisions in the spec answered (judge build-vs-Judge0, on-prem vs cloud, gVisor vs Firecracker).

**Tech introduced.** pnpm workspaces, Turborepo, Docker Compose, PostgreSQL 16, Redis 7, MinIO, Prisma, NestJS 11, Next.js 15, Zod, Pino, GitHub Actions.

### Work breakdown

| ID    | Task                                                | Owner | Est    | Depends |
| ----- | --------------------------------------------------- | ----- | ------ | ------- |
| P0-01 | Monorepo skeleton + tooling                         | C     | 0.5 ed | —       |
| P0-02 | Docker Compose dev stack                            | C     | 0.5 ed | P0-01   |
| P0-03 | `packages/protocol` — the shared contract           | A     | 1.5 ed | P0-01   |
| P0-04 | Database schema + migrations + seed                 | A     | 1 ed   | P0-02   |
| P0-05 | API skeleton: config, logging, health, error filter | C     | 0.5 ed | P0-01   |
| P0-06 | Auth: login, JWT, refresh, RBAC guards              | C     | 1.5 ed | P0-04   |
| P0-07 | Web skeleton: layout, auth pages, protected routes  | B     | 1 ed   | P0-05   |
| P0-08 | CI pipeline                                         | C     | 0.5 ed | P0-01   |
| P0-09 | `docs/` + ADR folder + runbook stubs                | A     | 0.5 ed | —       |

**P0-01 — Monorepo.** Create the tree in §17.1. Root `package.json` with pnpm workspaces; Turborepo pipeline (`build`, `lint`, `typecheck`, `test`); shared `tsconfig.base.json`; ESLint + Prettier; Husky pre-commit running lint-staged. _Done when:_ `pnpm i && pnpm typecheck` passes on an empty repo.

**P0-02 — Compose stack.** `docker-compose.dev.yml` with `postgres:16` (volume, healthcheck), `redis:7` (`--appendonly yes`), `minio` + a `mc` init container creating the `invigil-provenance` and `invigil-testdata` buckets, and Adminer. Ports fixed and documented. `make dev` wraps it. _Done when:_ a fresh clone reaches a running stack in under 5 minutes on a clean machine — time it, and fix it if it doesn't.

**P0-03 — `packages/protocol` ⭐.** This is the highest-leverage half-day of the project. It contains, as TypeScript types + Zod schemas + constants:

- `EventType` union — **the entire §2.1 catalogue, written out now**, even though only a few are emitted before Phase 3. Naming the events early is what keeps client, ingest, and report generation aligned.
- `SessionEvent`, `EventBatch` (with `seq`, `prev_hash`), `EditDelta`.
- Judge contracts: `ExecutionRequest`, `ExecutionResult`, `Verdict`, `Language`, `CaseResult`.
- REST DTOs for every endpoint in spec §13, and the WS frame union for both directions.
- `LockdownPolicy` and `IntegrityWeights` schemas with defaults.
- Error codes.

Publish a `CHANGELOG.md` inside the package; a breaking change here is a coordinated change everywhere. _Done when:_ both `apps/api` and `apps/web` import from it and `tsc` catches a deliberately mismatched field.

**P0-04 — Schema.** Implement spec §12 verbatim. Partition `session_events` by month. Seed script creates: 1 admin, 2 teachers, 40 students, 1 course, 1 exam with 3 problems (one per difficulty), sample + hidden cases, and a fake completed session so the report UI has data to render from day one. _Done when:_ `pnpm db:reset && pnpm db:seed` produces a browsable dataset in Adminer.

**P0-05/06 — API + auth.** NestJS with the Fastify adapter. Zod-validated env config; Pino logger with request-id middleware; global exception filter mapping to protocol error codes; `/healthz` (liveness) and `/readyz` (checks PG + Redis). Auth: Argon2id (`argon2` package, m=64MB t=3 p=1), access JWT 10 min + refresh 7 days stored hashed, `@Roles()` guard, per-IP login rate limit. Leave an SSO adapter interface (`AuthProvider`) with a `LocalProvider` implementation so OIDC drops in later without a refactor.

**P0-07 — Web skeleton.** Next.js App Router, Tailwind, a `(auth)` and `(app)` route group, middleware redirecting unauthenticated users, a typed API client generated from `packages/protocol`, and a design-token file (colours, spacing, the status palette green/amber/red used by the dashboard later).

**P0-08 — CI.** GitHub Actions: install → typecheck → lint → unit tests → build → build Docker images. Cache pnpm store and Turbo. Fail on `console.log` in `apps/api` (lint rule) — you want structured logs only.

**Demo.** Log in as a teacher and as a student; see empty dashboards; `/healthz` green; CI green on `main`.

**Exit criteria (M0)**

1. Fresh clone → running stack in ≤ 5 min, documented in `README.md`.
2. `packages/protocol` contains the full event catalogue and both apps compile against it.
3. Migrations + seed reproducible from scratch.
4. Login/RBAC works for all three roles; unauthorised access returns 403 with a protocol error code.
5. CI green, branch protection on `main` enabled.

**Phase risks.** Over-engineering the monorepo (timebox it to one day); designing the schema by committee (the spec already decided — implement it, log disagreements as ADRs).

---

## 6. Phase 1 — Execution Engine (Weeks 2–4)

**Goal.** Untrusted student code compiles and runs safely, fast, and with accurate resource accounting — behind a queue, with verdicts the rest of the system can trust.

**Entry.** M0 green. A Linux host (or VM) with nested virtualisation _not_ required for gVisor; ≥ 8 GB RAM for the images.

**Tech introduced.** Docker 27, gVisor (`runsc`), `isolate` 2.x, BullMQ 5, GCC 13, CPython 3.12, OpenJDK 21, Prometheus client, k6.

> **Fast-track option:** if the schedule is tight, spend 1 day standing up self-hosted **Judge0** behind the same `ExecutionRequest`/`ExecutionResult` interface (P1-02 defines it), unblock Phase 2 immediately, and complete P1-03…P1-11 in parallel. The interface means the swap is a config change. This is the single best schedule-risk hedge in the project.

### Work breakdown

| ID    | Task                                           | Owner | Est    | Depends |
| ----- | ---------------------------------------------- | ----- | ------ | ------- |
| P1-01 | Host prep: Docker + gVisor + cgroups v2        | A     | 1 ed   | —       |
| P1-02 | `apps/judge` skeleton + `Runner` interface     | A     | 1 ed   | P0-03   |
| P1-03 | Language images (C, C++)                       | A     | 1.5 ed | P1-01   |
| P1-04 | `isolate` integration & resource accounting    | A     | 2 ed   | P1-03   |
| P1-05 | Language images (Python, Java) + AppCDS        | A     | 1.5 ed | P1-04   |
| P1-06 | BullMQ queues (`run` / `submit`) + worker loop | A     | 1.5 ed | P1-02   |
| P1-07 | Warm pool manager                              | A     | 2 ed   | P1-04   |
| P1-08 | Verdict engine + output comparison modes       | C     | 1.5 ed | P1-02   |
| P1-09 | **Hostile-code security suite**                | A     | 2 ed   | P1-05   |
| P1-10 | Result cache + dedupe                          | C     | 0.5 ed | P1-06   |
| P1-11 | `POST /executions` + WS result push + metrics  | C     | 1.5 ed | P1-06   |
| P1-12 | Judge load test & tuning                       | A     | 1 ed   | all     |

**P1-01 — Host prep.** Install Docker; install gVisor and register the `runsc` runtime in `/etc/docker/daemon.json`; verify with `docker run --runtime=runsc alpine dmesg | head` (you should see gVisor's banner). Confirm cgroups v2 (`stat -fc %T /sys/fs/cgroup` → `cgroup2fs`). Create a dedicated `invigil-judge` bridge network with **egress denied** by firewall rule, and document the exact commands in `docs/runbooks/judge-host.md`.

**P1-02 — Judge skeleton + interface.** Define once, in `packages/protocol`:

```ts
export interface Runner {
  execute(req: ExecutionRequest): Promise<ExecutionResult>;
  warmup(lang: Language, n: number): Promise<void>;
  health(): Promise<{ pool: Record<Language, number> }>;
}
```

Implementations: `LocalRunner` (dev, no isolation — **never** enabled outside `NODE_ENV=development`, enforced at boot), `Judge0Runner` (fast-track), `SandboxRunner` (the real one). Everything downstream depends only on the interface.

**P1-03 — Language images.** One image per language, pinned by digest, built from a common base. C/C++: `gcc:13-slim` reduced to what's needed, static linking, precompiled `bits/stdc++.h` header dropped in (this alone removes ~300 ms per C++ compile). Each image ships a `/opt/lang.json` describing compile and run commands so the worker stays language-agnostic. Images are built in CI, scanned (Trivy), and pushed to a local registry.

**P1-04 — `isolate` integration ⭐.** `isolate` gives per-run wall time, CPU time, peak RSS, exit code, and kill reason — you cannot produce honest TLE/MLE verdicts without something like it. Wire it as:

```
isolate --box-id=$N --cg --processes=64 \
        --mem=$MEM_KB --time=$CPU_S --wall-time=$((CPU_S*2)) \
        --fsize=8192 --stdin=in.txt --stdout=out.txt --stderr=err.txt \
        --meta=meta.txt --run -- /box/main
```

Parse `meta.txt` into `CaseResult`. Unit-test the parser against captured fixtures for each kill reason (`TO`, `SG`, `RE`, `XX`).

**P1-05 — Python & Java.** Python: `python3 -S -B` and a `py_compile` pre-pass so syntax errors become `CE` rather than `RE`. Java: enforce `Main` as the public class name, `javac` then `java -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xshare:on` with an **AppCDS archive** baked into the image (drops JVM start from ~250 ms to ~80 ms). Measure before and after; record both numbers in `docs/benchmarks.md`.

**P1-06 — Queues.** Two BullMQ queues: `exec:run` (priority 1, TTL 30 s, no retry — a stale interactive result is useless) and `exec:submit` (priority 5, 1 retry, TTL 5 min, dead-letter queue). Worker concurrency = `min(cores − 2, 8)`. Graceful shutdown drains in-flight jobs. Emit `job_waiting_ms` and `job_processing_ms` histograms.

**P1-07 — Warm pool ⭐.** A `PoolManager` per language keeping `K` prepared sandboxes; `acquire()` in ~10 ms, `release()` destroys and asynchronously replaces. Never reuse a box across submissions. Handle the cold-start path (pool empty → create synchronously, count a `pool_miss` metric). Expose `available/total` per language on `/metrics` and alert below 20% for 10 s.

**P1-08 — Verdicts.** Implement `AC/WA/TLE/MLE/RE/CE/OLE/IE` and the four comparison modes (exact, trim-trailing, token, float-epsilon). Compile stderr is **path-scrubbed** before it reaches a student (`/box/main.cpp` → `main.cpp`) — leaking sandbox paths is both a security smell and confusing. Golden-file tests for every verdict.

**P1-09 — Hostile-code suite ⭐ (do not skip).** A directory of adversarial programs run in CI on every image change:

| Test                                               | Expected                                                           |
| -------------------------------------------------- | ------------------------------------------------------------------ |
| `fork()` bomb                                      | killed by `pids.max`, verdict `RE`, host unaffected                |
| 4 GB `malloc` + touch                              | `MLE`, no host OOM                                                 |
| `while(1){}`                                       | `TLE` at the CPU limit                                             |
| `sleep(60)`                                        | killed by the wall-clock limit (this is the one naive judges miss) |
| open TCP socket to 8.8.8.8 / DNS lookup            | fails, network unreachable                                         |
| read `/etc/shadow`, `/proc/1/environ`, host mounts | denied                                                             |
| write 10 GB to stdout                              | `OLE`, truncated at 64 KB, disk unaffected                         |
| write to `/`, `/usr`                               | read-only FS error                                                 |
| `ptrace`, `mount`, `unshare`, `bpf`                | blocked by seccomp                                                 |
| leave a background process behind                  | box teardown kills the whole cgroup                                |
| infinite recursion (stack)                         | `RE` (SIGSEGV), clean                                              |
| read the previous submission's files               | impossible — fresh box                                             |

_Done when:_ all pass, and the run is part of CI, not a one-off.

**P1-10 — Cache.** Redis key `exec:{sha256(source|lang|testset_version)}`, TTL 1 h, `run` mode only. Students re-run identical code constantly; expect a 20–35% hit rate.

**P1-11 — API surface.** `POST /api/v1/executions` → `202 {execution_id}`; result delivered over WS (`execution_result`) with `GET /executions/:id` as the poll fallback. Per-student in-flight limit of 1 and a 3 s cooldown, both returning friendly protocol errors. Prometheus histograms per pipeline stage (spec §11.6) so NFR-1 becomes measurable, not aspirational.

**P1-12 — Load test.** k6: 500 mixed jobs, 60 concurrent. Tune worker concurrency and pool depth until p95 < 2 s. Record the tuning table in `docs/benchmarks.md`.

**Demo.** A curl script submits C, C++, Python and Java programs — including a fork bomb and an infinite loop — and prints verdicts with timings, while `htop` shows the host unbothered.

**Exit criteria (M1)**

1. All four languages compile and run with correct verdicts across the golden-file suite.
2. **Every hostile-code test passes**, in CI.
3. 500 mixed jobs: p50 < 900 ms, p95 < 2 s for C++ with 3 cases.
4. Warm pool holds ≥ 80% availability under the load test.
5. No cross-submission contamination (proved by a test that writes a file and a second run that cannot see it).
6. `/metrics` exposes queue depth, pool availability, and per-stage latency.

**Phase risks.** gVisor setup pain on an unusual kernel (fallback: `runc` + full seccomp/AppArmor + user namespaces for dev only, gVisor mandatory in prod — document the difference); underestimating `isolate`'s learning curve (budget the full 2 days); Java start-up dominating the p95 (AppCDS is the fix).

---

## 7. Phase 2 — Exam Core (Weeks 5–7)

**Goal.** A teacher can author an exam and a student can sit it, end to end, with grading — **and with no anti-cheat whatsoever.** This is the phase most projects skip to their cost.

**Entry.** M1 green (or Judge0 fast-track running behind the `Runner` interface).

**Tech introduced.** Monaco via `@monaco-editor/react`, TanStack Query, react-hook-form + Zod resolvers, `remark`/`rehype` with sanitiser + KaTeX, `dexie` (IndexedDB), `adm-zip` for test-case upload.

### Work breakdown

| ID    | Task                                                                      | Owner | Est    | Depends      |
| ----- | ------------------------------------------------------------------------- | ----- | ------ | ------------ |
| P2-01 | Course & enrolment CRUD + CSV import                                      | C     | 1 ed   | M0           |
| P2-02 | Exam CRUD + lifecycle (draft→published→running→closed)                    | C     | 1.5 ed | P2-01        |
| P2-03 | Problem authoring UI (Markdown + preview, limits, starter code)           | B     | 2 ed   | P2-02        |
| P2-04 | Test-case management: zip upload, parse, validate vs reference solution   | C     | 2 ed   | P2-03, M1    |
| P2-05 | Publish-time validation gate                                              | C     | 1 ed   | P2-04        |
| P2-06 | Session lifecycle API (create/start/get) + **server-authoritative timer** | A     | 2 ed   | P2-02        |
| P2-07 | Student exam shell: problem nav, statement pane, timer, layout            | B     | 2 ed   | P2-06        |
| P2-08 | Monaco integration + language switching + starter code                    | B     | 2 ed   | P2-07        |
| P2-09 | Draft autosave: IndexedDB + server snapshots + recovery                   | B     | 1.5 ed | P2-08        |
| P2-10 | Run flow: request, spinner, sample-case results with diff                 | B     | 1.5 ed | P1-11, P2-08 |
| P2-11 | Submit flow + final submit + read-only state                              | B/C   | 1.5 ed | P2-10        |
| P2-12 | Scoring engine + regrade command                                          | C     | 1.5 ed | P2-11        |
| P2-13 | Student results page (per `result_visibility`)                            | B     | 1 ed   | P2-12        |
| P2-14 | E2E test: full exam lifecycle (Playwright)                                | C     | 1.5 ed | all          |

**P2-04 — Test cases.** Accept a zip of `01.in`/`01.out` pairs (also accept `input01.txt`/`output01.txt`), store contents in MinIO, rows in Postgres. Mark samples explicitly. **Validate by running the teacher's reference solution against every case through the real judge** and refusing to save cases the reference solution fails — this catches trailing-newline and format mistakes before they cost a cohort their marks.

**P2-05 — Publish gate.** An exam cannot be published unless: ≥ 1 problem, every problem has ≥ 1 sample and ≥ 3 hidden cases, a reference solution passes all cases in every allowed language, limits are set, the window is in the future, and a lockdown policy is attached. Show a checklist UI. This gate prevents most exam-day disasters.

**P2-06 — The timer ⭐.** Implement exactly as spec'd:

- `POST /sessions/:id/start` is **idempotent** — it writes `started_at` and `ends_at = started_at + duration` once, inside a transaction with `SELECT … FOR UPDATE`, and every subsequent call returns the same values.
- `GET /sessions/:id` returns `server_now` and `ends_at`; the client renders `ends_at − server_now` and re-syncs on every `time_sync` frame (30 s).
- Server enforces expiry: any execution or submit after `ends_at + grace(5 s)` is rejected with `SESSION_EXPIRED`.
- Extensions mutate `ends_at` only through the audited endpoint.
  Write unit tests for: double-start, start after `closes_at`, submit at `ends_at ± 1 s`, extension mid-session, and clock skew of ±10 minutes on the client.

**P2-08 — Monaco.** Load via the ESM path with an explicit worker config (or you will fight a bundler for a day). Configure: `automaticLayout`, `minimap: false`, `fontSize` control, `tabSize` per language, bracket colourisation, and `quickSuggestions` **off by default** with a per-exam toggle — teachers usually want autocomplete disabled in an assessment, and it also keeps `manual_ratio` (§2.1-C) clean. Wrap it in an `<EditorAdapter>` component so the lockdown hooks in Phase 3 attach in one place, and so CodeMirror could replace it later.

**P2-09 — Autosave.** Dexie table `drafts{sessionId, problemId, source, version, updatedAt}`, written on a 400 ms debounce; server `PUT …/drafts/:problemId` every 10 s and on `visibilitychange`/`beforeunload`. On mount, reconcile local vs server by `version` and take the newer, showing a toast if they differed. Test by killing the browser tab mid-typing.

**P2-14 — E2E.** One Playwright spec that: seeds a course, authors an exam with 2 problems, publishes it, logs in as a student, starts, types a solution, runs it (fails), fixes it, runs (passes), submits, ends the exam, and asserts the teacher sees the score. This test is your regression net for the rest of the project — keep it green.

**Demo.** A teacher in one browser authors and publishes an exam; a student in another browser sits and submits it; the teacher opens the results.

**Exit criteria (M2)**

1. Full lifecycle works end-to-end, proved by the Playwright spec in CI.
2. Timer is server-authoritative and survives refresh, clock tampering, and API restart.
3. Draft recovery works after a hard tab kill (manually verified and documented).
4. Publish gate blocks every malformed exam in its test matrix.
5. Scores are recomputable: `regrade` produces identical results from stored submissions.
6. Run p95 measured from the browser (not curl) is < 2 s on the dev LAN.

**Phase risks.** Monaco bundling/worker setup (timebox 4 h, then use the CDN loader); scope creep in the authoring UI (rich WYSIWYG is not needed — Markdown + live preview is enough); teachers' real test data being messier than your parser expects (get one real lab's cases from a lecturer **this week**, not in Week 13).

---

## 8. Phase 3 — Lockdown & Provenance (Weeks 8–10)

**Goal.** Deliver the Activity Monitoring Charter (§2): block what can be blocked, record everything else, and make the record tamper-evident and replayable.

**Entry.** M2 green. Do not start Phase 3 with Phase 2 defects open.

**Tech introduced.** Fullscreen API, Keyboard Lock API, `beforeinput`, Page Visibility API, Window Management API (`getScreenDetails`), Web Worker, `CompressionStream`, Dexie (already present), `ws` on the server, Redis Streams for ingest.

### 8.1 Work breakdown — client lockdown (Engineer B)

| ID    | Task                                                       | Est    | Notes                                                                                                                                             |
| ----- | ---------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| P3-01 | `LockdownKernel` state machine (`PRE_FLIGHT→…→SUBMITTED`)  | 1.5 ed | Framework-agnostic class + React binding; unit-tested with fake events                                                                            |
| P3-02 | Fullscreen manager + freeze overlay UX                     | 1.5 ed | Single-gesture engage (spec §8.2); overlay states: exited / hidden / frozen-by-invigilator                                                        |
| P3-03 | Keyboard Lock + escape-key catalogue                       | 1.5 ed | Feature-detect; request `Escape`,`F11`; capture-phase `keydown` table covering **every row of §2.1-A**; each emits `ESCAPE_ATTEMPT{key, blocked}` |
| P3-04 | Paste interception, all five layers                        | 2 ed   | §2.1-B; each layer tagged in the event so the report can say _which_ route was tried                                                              |
| P3-05 | Focus/visibility/idle/screens telemetry                    | 1.5 ed | Pair away-events with durations; separate `blur-without-hidden` (second monitor) from tab switch                                                  |
| P3-06 | **Provenance recorder** (edit deltas + key classes)        | 2.5 ed | Ring buffer → Web Worker → gzip → batched frames; **zero network work on the input path**                                                         |
| P3-07 | Offline buffer + resend (Dexie) + hash chain               | 1.5 ed | Persist unacked batches; `prev_hash` chaining; resend on reconnect by `seq`                                                                       |
| P3-08 | Pre-flight gate UI + capability profile                    | 2 ed   | Spec §8.6 including `getScreenDetails()` single-display check and the judge smoke test                                                            |
| P3-09 | Rules & consent screen + Start Exam gesture                | 1 ed   | Policy version logged; plain-language list of what is recorded                                                                                    |
| P3-10 | Statement protection: `user-select`, watermark, copy block | 1 ed   | Per-candidate tiled watermark; canvas mode behind a flag                                                                                          |
| P3-11 | Violation UX: warnings, counters, re-entry                 | 1 ed   | Non-hostile copy; "2 warnings remaining"; never blame the student for a network drop                                                              |

### 8.2 Work breakdown — server ingest & replay (Engineer A)

| ID    | Task                                                     | Est    | Notes                                                                                       |
| ----- | -------------------------------------------------------- | ------ | ------------------------------------------------------------------------------------------- |
| P3-12 | WS gateway: tickets, hello/heartbeat, backpressure       | 2 ed   | One-time ticket redemption; 1 MB outbound cap; drop deltas before violations under pressure |
| P3-13 | Event ingest pipeline → Redis Stream → writer → PG/MinIO | 2 ed   | Batch verify `prev_hash`; append to the session blob; write summary rows                    |
| P3-14 | Chain verification + session signing at close            | 1 ed   | Store `head_hash`; sign `(session_id, head_hash, ends_at)`                                  |
| P3-15 | `TELEMETRY_GAP` detection (server-side)                  | 1 ed   | Missed heartbeats → gap events; classify infra vs suspicious using API error correlation    |
| P3-16 | Freeze/unfreeze/warn control channel                     | 1 ed   | Server can command the client; client state machine obeys and logs                          |
| P3-17 | Replay reconstruction service                            | 2 ed   | Apply deltas → source at time `t`; snapshot every 500 deltas so seeking is O(1)             |
| P3-18 | Replay player v1 (UI)                                    | 2.5 ed | Scrubber, play/pause, speed, event markers, jump-to-flag                                    |
| P3-19 | Escape-attempt & input-integrity event tests             | 1.5 ed | Playwright: simulate F11/Esc/Ctrl+T/paste/drop and assert stored events                     |

**P3-06 — the recorder, in detail.** Three moving parts, kept strictly separate:

1. **Collector (main thread, hot path).** `editor.onDidChangeModelContent` and `keydown` push fixed-shape objects into a preallocated ring buffer. No allocation-heavy work, no JSON, no crypto here. Target: < 0.2 ms per event.
2. **Batcher (Web Worker).** Every 500 ms, drains the buffer, serialises, computes `prev_hash` (SHA-256 via `crypto.subtle`), gzips via `CompressionStream`, and posts the frame to the WS sender. If the socket is down, hands it to Dexie instead.
3. **Sender.** Owns `seq`, retries, and acknowledgement bookkeeping.

Keystroke correlation for `manual_chars` happens here: maintain a small `keyBudget` counter incremented on `keydown` and consumed by the next delta; a delta that consumes zero keystrokes is `synthetic`. Unit-test this with scripted sequences: normal typing, autocomplete accept, undo, multi-cursor edit, and a simulated 800-char injection.

**P3-13 — ingest.** WS gateway writes raw batches to a Redis Stream (`XADD sessions:{id}`) and returns `ack` immediately — the gateway never blocks on Postgres. A consumer group of writers verifies chains, appends compressed batches to the session's MinIO object, and inserts violation-class events into `session_events` (edit deltas stay in the blob; only summaries hit Postgres). Design for at-least-once with `seq` dedupe.

**Demo.** A student session where the tester presses F11, Esc, Ctrl+T, alt-tabs, right-clicks, tries three pastes and one drag-drop, unplugs the network for 30 s, then submits — followed by a replay of that exact session with every action marked on the timeline.

**Exit criteria (M3)**

1. **Every row of §2.1 emits its event**, verified by an automated or scripted manual test — walk the table row by row in the review.
2. Paste is blocked via all five routes; each blocked attempt records layer, length and hash.
3. Fullscreen exit freezes the workspace; re-entry requires a gesture; both are logged.
4. Killing the network for 60 s loses **zero** events (they arrive on reconnect, chain intact).
5. Chain verification detects a deliberately tampered stored batch.
6. Replay reconstructs the final source **byte-identically** to the submitted source (assert this in CI — it is the single best proof the recorder is correct).
7. Editor input latency stays < 16 ms with the recorder running (measure with `performance` marks under a 4× CPU throttle).
8. Feature-degradation path verified on Firefox and Safari; capability profile stored.

**Phase risks.** Recorder jank on low-end lab PCs (mitigate with the Web Worker split and a 4× throttled test); Keyboard Lock differences across browsers (feature-detect, never assume); over-blocking that traps honest students (always provide a visible way back in); privacy creep — resist any temptation to log raw keys outside the editor.

---

## 9. Phase 4 — Proctoring, Activity Report & Grading (Weeks 11–12)

**Goal.** Turn the recorded stream into things a teacher can act on: a live room view during the exam, and the **Session Activity Report** (§2.2) after it.

**Entry.** M3 green.

**Tech introduced.** Redis pub/sub fan-out, `recharts` (or lightweight SVG) for the timeline, `@react-pdf/renderer` or headless-Chrome print for PDF, `json2csv`.

### Work breakdown

| ID    | Task                                                                                       | Owner | Est    | Depends |
| ----- | ------------------------------------------------------------------------------------------ | ----- | ------ | ------- |
| P4-01 | Dashboard data pipeline: per-session live state in Redis + debounced fan-out               | A     | 2 ed   | P3-13   |
| P4-02 | Live proctoring grid (tiles, status colours, sort/filter by concern)                       | B     | 2 ed   | P4-01   |
| P4-03 | Student drill-down panel (live event feed, current problem, last run)                      | B     | 1.5 ed | P4-02   |
| P4-04 | Invigilator actions (warn, unfreeze, extend, force-submit, revoke, room pause) + audit log | C     | 2 ed   | P3-16   |
| P4-05 | **Feature extraction job** (§2.1-C metrics + spec §10.2 features)                          | A     | 2.5 ed | P3-13   |
| P4-06 | **Session Activity Report** — page, timeline, logs, flags                                  | B     | 3 ed   | P4-05   |
| P4-07 | Integrity Index + bands + explainable flag sentences                                       | A     | 1.5 ed | P4-05   |
| P4-08 | Exports: results CSV, per-student PDF, MOSS/JPlag zip                                      | C     | 1.5 ed | P4-06   |
| P4-09 | Grade review UI: sort by concern, override with mandatory reason                           | C     | 1.5 ed | P4-07   |
| P4-10 | Audit-log viewer (incl. who opened which replay)                                           | C     | 1 ed   | P4-04   |

**P4-01 — fan-out discipline.** The gateway maintains a compact per-session state object in Redis (`state`, `current_problem`, `away_now`, `violations_count`, `last_seen`, `concern`). The dashboard subscribes to `exam:{id}` and receives **debounced aggregate diffs every 250 ms** — never raw student deltas. With 200 students this is the difference between a smooth dashboard and a melted browser.

**P4-05 — feature extraction ⭐.** An async job triggered on `SESSION_END` (and re-runnable via `POST /sessions/:id/reanalyse`):

1. Stream the session blob from MinIO, decompress batch by batch (never load a whole session into memory).
2. Fold into an accumulator computing every §2.1-C metric plus away-time aggregation, escape-attempt counts by key, paste attempts by layer, per-problem splits, and the per-minute typing histogram for the timeline.
3. Write `integrity_report` JSONB + `integrity_index` on the session; store the per-minute series alongside.
4. Idempotent and versioned (`analysis_version`), so improving the analytics later can re-run over old exams.

Test with three synthetic fixture streams — _genuine authoring_, _transcription_, _autotyper_ — generated by a script in `packages/fixtures`. Assert that they land in distinguishable bands. These fixtures are also what you demo to the department.

**P4-06 — the report.** Build exactly §2.2, in this order: header → tiles → escape log → input-integrity log → work-product table → timeline → flags → index. (Build the timeline last; it is the fiddliest and the least essential.) Every log row links to `replay?t=…`. Every page carries the standing caveat that this is evidence, not a finding.

**P4-07 — flag sentences.** Flags are generated from templates with real numbers and always include the comparison baseline, e.g.:

> _"At 00:23:14 the candidate left the exam window for 71 s, then typed 412 characters in 38 s with 2 backspaces. Session average: 41 chars per 38 s with 11% backspaces."_

Never emit a flag that a teacher cannot verify in the replay in under 30 seconds.

**Demo.** Run a mock exam with 5 people (colleagues, friends — instruct two of them to cheat in specific ways). Watch the live grid; afterwards, open all five Activity Reports and see whether the two cheaters are distinguishable **without knowing in advance who they were.** This is the real test of the whole product.

**Exit criteria (M4)**

1. Live grid handles 200 simulated sessions at < 5% CPU on a normal laptop; updates land within 500 ms (NFR-4).
2. All invigilator actions work, are audited with reasons, and take effect on the client within 1 s.
3. Activity Report renders every section of §2.2 with real data and links into the replay.
4. The three fixture streams land in the expected bands; genuine authoring never exceeds `Review`.
5. Exports open cleanly in Excel and a PDF viewer; MOSS/JPlag zip is accepted by JPlag.
6. Every grade change requires a reason and appears in the audit log.

**Phase risks.** Dashboard performance (fixed by the debounce discipline in P4-01); over-tuning the index on synthetic fixtures (validate against the Phase 5 pilot's real data before trusting thresholds); teachers finding the report overwhelming (usability-test it with one real lecturer in Week 12, not Week 14).

---

## 10. Phase 5 — Hardening & Pilot (Weeks 13–14)

**Goal.** Prove the system survives 200 students, a hostile CS student, and a bad day — then run a real exam.

**Entry.** M4 green. A pilot lecturer, a course, a date, and a lab booked (do this in **Week 8**, not Week 13 — lead times are the schedule risk here).

### Work breakdown

| ID    | Task                                                        | Owner | Est    |
| ----- | ----------------------------------------------------------- | ----- | ------ |
| P5-01 | Full-system load test: 200 concurrent + submit stampede     | A     | 2 ed   |
| P5-02 | Chaos drills (kill worker / Redis / API / network mid-exam) | A     | 1.5 ed |
| P5-03 | **Red-team session** (spec §22.3, all 10 scenarios)         | all   | 2 ed   |
| P5-04 | Accessibility pass + accommodations mode                    | B     | 2 ed   |
| P5-05 | Backup & restore drill (PG + MinIO, timed)                  | C     | 1 ed   |
| P5-06 | Lab Hardening Guide + IT handover (network + Chrome policy) | C     | 1 ed   |
| P5-07 | Student-facing rules page + 2-minute walkthrough video      | B     | 1 ed   |
| P5-08 | Teacher quick-start guide + exam-day runbook                | C     | 1 ed   |
| P5-09 | Monitoring dashboards + alerts (Grafana)                    | A     | 1 ed   |
| P5-10 | **Dry run** with 15–20 volunteers, full lockdown            | all   | 1 ed   |
| P5-11 | Defect burn-down from the dry run                           | all   | 2 ed   |
| P5-12 | **Pilot exam** + on-site support                            | all   | 1 ed   |
| P5-13 | Retro, metrics write-up, Phase 6 grooming                   | all   | 1 ed   |

**P5-01 — load test targets.** k6 scenarios from spec §16.4. Pass = NFR-1/2/4/7 hold with 200 virtual students typing at 4 keystrokes/s, one run per 90 s, and 200 submits inside 15 s. Record the numbers; they are what you show the department.

**P5-02 — chaos drills.** For each: kill the process, observe, and confirm the student-visible behaviour matches spec §17. Write the observed behaviour into the runbook. If any drill costs a simulated student their work, stop and fix before the pilot.

**P5-03 — red team.** Recruit 3–4 strong students (offer credit or pizza; do it openly). Give them the URL and 90 minutes to cheat. **Do not tell them what is monitored.** Then show them the reports. Two outcomes, both valuable: bugs you'd never have found, and the most persuasive evidence the department will ever see. Write it up as `docs/red-team-2026-XX.md`.

**P5-04 — accessibility.** Keyboard navigation throughout; ARIA on the editor shell and dialogs; contrast check; screen-reader smoke test on the accommodations path (DOM statements, no keyboard lock, extra time). Verify a student on the accommodations profile is never flagged for the differences the profile causes.

**P5-10 — dry run (non-negotiable).** Same lab, same machines, same browser policy, same time of day, a real 45-minute exam with 15–20 volunteers, and **a paper fallback in the room**. Measure: time to get everyone started, support questions per student, any freeze that wasn't the student's fault, and p95 run latency from the real lab network.

**P5-12 — pilot day.** Follow §14.1. Two engineers physically present. One watches the Grafana dashboard, one handles the room. The lecturer runs the exam; you never touch a student's machine without their permission.

**Exit criteria (M5)**

1. Load test passes at 200 concurrent.
2. All chaos drills end with zero student work lost.
3. Red team: every technique is blocked or clearly visible in the report.
4. Restore drill completes within 30 minutes from cold backups.
5. Dry run: zero infrastructure-caused disruptions; median time-to-start under 3 minutes.
6. Pilot exam completed; every flagged session reviewed by the lecturer with a defensible conclusion; retro documented.

---

## 11. Phase 6 — Post-pilot backlog

Prioritise against pilot feedback, not against this order.

| Item                                                         | Value                              | Est           |
| ------------------------------------------------------------ | ---------------------------------- | ------------- |
| Problem **variants** + parameterised generators (spec §15.1) | Very high — kills question-sharing | 8 ed          |
| Moodle/LMS **LTI 1.3** integration (roster + grade passback) | High — removes double data entry   | 10 ed         |
| **SEB mode** with Browser Exam Key verification              | High for finals                    | 5 ed          |
| Multi-file projects + unit-test grading (JUnit/pytest)       | High for advanced labs             | 12 ed         |
| Cross-student similarity built in (JPlag as a service)       | Medium                             | 6 ed          |
| Cohort analytics for teachers ("which concept failed?")      | Medium                             | 6 ed          |
| Interactive problems (judge talks to the program)            | Medium                             | 8 ed          |
| Question bank across semesters with usage history            | Medium                             | 5 ed          |
| Replay player v2 (side-by-side with events, export clip)     | Medium                             | 5 ed          |
| Optional webcam proctoring behind policy flag                | **Low — resist**                   | 15 ed + legal |

---

## 12. Cross-cutting workstreams

These run continuously; assign them explicitly or they will not happen.

| Workstream         | Owner    | Cadence         | Deliverable                                                                                                                          |
| ------------------ | -------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Documentation**  | rotating | every PR        | README, ADRs (`docs/adr/NNNN-title.md`) for every non-obvious decision, runbooks                                                     |
| **Security**       | A        | weekly 1 h      | Dependency audit, image rebuild, threat-model review at each phase gate                                                              |
| **Performance**    | A        | each phase gate | Benchmarks re-run and recorded in `docs/benchmarks.md`; regressions block the gate                                                   |
| **Accessibility**  | B        | each phase gate | Keyboard + contrast pass on new screens                                                                                              |
| **Privacy/ethics** | Lead     | P0, P3, P5      | Data-inventory doc, retention job, ethics-committee submission **filed by end of Week 8** (approval lead times can exceed the build) |
| **Stakeholders**   | Lead     | fortnightly     | 20-min demo to the pilot lecturer + department head; their feedback outranks this plan                                               |

---

## 13. Environments & release process

| Env         | Where                             | Data            | Purpose                                                     |
| ----------- | --------------------------------- | --------------- | ----------------------------------------------------------- |
| **dev**     | Each laptop, Docker Compose       | Seed            | Daily work; `LocalRunner` allowed                           |
| **staging** | The eventual prod box (or a twin) | Anonymised copy | Load tests, chaos drills, dry run; identical images to prod |
| **prod**    | On-prem department server         | Real            | Exams only                                                  |

**Release process.** Tag `vX.Y.Z` → CI builds and pushes images by digest → deploy to staging → smoke suite (Playwright happy path + a judge smoke test) → manual approval → deploy to prod. **Freeze window: no deploys within 48 h of a scheduled exam, ever.** Rollback = re-point the compose file at the previous digest and restart; database migrations must be backward-compatible for one release so rollback never needs a down-migration.

**Configuration to review before every exam day:** exam window and duration, lockdown policy, worker count and pool depth, disk free space, backup completed, alerting reachable on someone's phone.

---

## 14. Runbooks

### 14.1 Exam-day runbook

**T−24 h**

1. Confirm the exam is `published`, publish gate green, cases validated.
2. Confirm lab network policy + Chrome policies are live on the exam machines (spot-check three).
3. Verify backups from last night; check disk headroom (≥ 3× expected exam data).
4. Scale judge workers for the cohort; pre-warm pools; run a synthetic exam of 5 sessions.
5. Confirm no deploy is scheduled. Print the paper fallback.

**T−30 min** 6. Open Grafana: queue depth, pool availability, WS connections, error rate. 7. Confirm two staff have the invigilator role and know the pause/extend buttons. 8. Post the rules page URL on the projector.

**T−0 → exam** 9. Students log in and run pre-flight; help anyone blocked (usually: second monitor, or a browser that needs updating). 10. Lecturer announces start; students click **Start Exam**. 11. Watch the grid. Investigate red tiles by talking to the student, never by remote action alone. 12. Log every intervention with a reason — the audit trail is what protects you and the student later.

**Incidents**

- _One student frozen unfairly_ → unfreeze + extend that student by the lost time.
- _Room-wide problem (power, network, projector)_ → `POST /exams/:id/pause`, announce, fix, resume. Every clock is preserved.
- _Judge saturated_ (queue depth climbing) → scale workers; if impossible, announce that Run is queued and extend the room by the delay.
- _Total platform failure_ → paper fallback; export whatever drafts exist from the last server snapshots (`GET /exams/:id/drafts-export`) and grade from them.

**T+0** 13. Confirm all sessions closed; wait for feature-extraction jobs to finish (dashboard shows progress). 14. Export results CSV + reports; hand the flagged list to the lecturer with the review guidance sheet.

### 14.2 Incident runbook (skeleton, expand as you go)

`Judge queue depth > 200 for 60 s` → check worker health, pool misses, whether one student's code is looping → scale/restart workers.
`WS disconnect rate > 10%/min` → check gateway CPU and the lab switch → students are unaffected in-editor; reassure the room.
`Postgres connections exhausted` → check pool config, kill idle-in-transaction, restart API nodes one at a time.
`Chain verification failures on a session` → do **not** delete anything; snapshot the blob, flag the session for manual review, and investigate offline.

---

## 15. Milestones & acceptance gates

| ID     | Milestone              | Week | The one question the gate answers                                                       |
| ------ | ---------------------- | ---- | --------------------------------------------------------------------------------------- |
| **M0** | Foundations            | 1    | Can any engineer run the whole system in 5 minutes?                                     |
| **M1** | Execution engine       | 4    | Can we run hostile student code safely, in under a second?                              |
| **M2** | Exam core              | 7    | Can a real exam be authored, sat, and graded — without any anti-cheat?                  |
| **M3** | Lockdown & provenance  | 10   | Is every action in §2.1 either blocked or visible in the replay?                        |
| **M4** | Proctoring & reporting | 12   | Can a teacher, given only the report, tell who cheated — without being told in advance? |
| **M5** | Pilot                  | 14   | Did 40 real students sit a real exam with zero infrastructure-caused disputes?          |

A gate is passed only when **every** exit criterion of its phase is demonstrably green, in a review with the whole team present. A missed gate moves the schedule; it never converts into "we'll fix it in the next phase".

---

## 16. Schedule risk & what to cut

**Most likely overruns**, in order: P1 sandbox setup (+3–5 d), P3-06 recorder tuning (+2–3 d), P4-06 report UI (+2–3 d), and non-engineering lead times (ethics approval, IT policy changes, lab booking).

**If you are two weeks behind at Week 10, cut in this exact order:**

1. Replay player polish → keep a raw "source at time `t`" view + event list.
2. PDF export → CSV only.
3. Canvas statement mode → DOM + watermark only.
4. Live dashboard tiles → a simple auto-refreshing table.
5. DevTools heuristics → shortcut blocking only.
6. Result caching → accept slower runs.

**Never cut:** the hostile-code suite (P1-09), the server-authoritative timer (P2-06), the provenance recorder + offline buffer (P3-06/07), replay-equals-submission verification (M3 criterion 6), the human-review rule in reporting, or the dry run (P5-10).

**Buffer policy.** Weeks 15–16 are real buffer, not extra scope. If you reach Week 14 on time, spend them on defect burn-down and the pilot retro, not on Phase 6 features.

---

## 17. Appendices

### 17.1 Repository layout

```
invigil/
├─ apps/
│  ├─ web/                 # Next.js 15 — student workspace, teacher console, dashboard, replay
│  │  ├─ app/(auth)/ (app)/exam/[sessionId]/ …
│  │  └─ src/lockdown/     # LockdownKernel, paste layers, provenance recorder, worker
│  ├─ api/                 # NestJS — auth, exams, sessions, submissions, reports
│  ├─ gateway/             # NestJS + ws — realtime ingest & fan-out (separate process)
│  └─ judge/               # worker: queue consumer, pool manager, sandbox runner
├─ packages/
│  ├─ protocol/            # ⭐ shared types, Zod schemas, event catalogue, error codes
│  ├─ ui/                  # shared components + design tokens
│  ├─ analysis/            # feature extraction + integrity index (pure functions, heavily tested)
│  └─ fixtures/            # synthetic event streams: genuine / transcribed / autotyped
├─ infra/
│  ├─ compose/             # dev + prod compose files
│  ├─ images/              # language images (c, cpp, python, java) + base
│  ├─ policies/            # seccomp profiles, Chrome enterprise policy JSON
│  └─ grafana/             # dashboards, alert rules
├─ db/migrations/
├─ tests/{e2e,load,hostile}/
└─ docs/{adr,runbooks,benchmarks.md,red-team,spec.md,devplan.md}
```

### 17.2 Key environment variables

```bash
NODE_ENV, LOG_LEVEL
DATABASE_URL, REDIS_URL, S3_ENDPOINT/S3_KEY/S3_SECRET/S3_BUCKET_PROVENANCE
JWT_SECRET, JWT_ACCESS_TTL=10m, JWT_REFRESH_TTL=7d
RUNNER=sandbox|judge0|local        # 'local' rejected unless NODE_ENV=development
JUDGE_CONCURRENCY=6, POOL_DEPTH_PER_LANG=4, JUDGE_RUNTIME=runsc
EXEC_MAX_SOURCE_BYTES=65536, EXEC_OUTPUT_CAP_BYTES=65536
WS_TICKET_TTL=30s, WS_MAX_OUTBOUND_BYTES=1048576
TELEMETRY_BATCH_MS=500, HEARTBEAT_MS=5000
PROVENANCE_RETENTION_DAYS=210
```

### 17.3 Command cheat-sheet

```bash
pnpm i && make dev              # full stack up
pnpm db:reset && pnpm db:seed   # clean database with demo data
pnpm --filter judge dev         # judge worker with hot reload
pnpm test:hostile               # the security suite (P1-09)
pnpm test:e2e                   # Playwright exam lifecycle
pnpm load:exam -- --vus 200     # k6 full-exam load scenario
pnpm analyse -- --session <id>  # re-run feature extraction on one session
```

### 17.4 Phase-by-phase technology introduction (quick reference)

| Phase | First appears                                                                                                                                              |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| P0    | pnpm/Turborepo · Docker Compose · PostgreSQL 16 · Redis 7 · MinIO · Prisma · NestJS · Next.js · Zod · Pino · GitHub Actions                                |
| P1    | gVisor `runsc` · `isolate` · GCC 13 · CPython 3.12 · OpenJDK 21 + AppCDS · BullMQ · Prometheus · k6                                                        |
| P2    | Monaco · TanStack Query · react-hook-form · remark/rehype + KaTeX · Dexie · adm-zip                                                                        |
| P3    | Fullscreen API · Keyboard Lock API · `beforeinput` · Page Visibility API · Window Management API · Web Worker · `CompressionStream` · `ws` · Redis Streams |
| P4    | Redis pub/sub fan-out · charting lib · PDF renderer · json2csv                                                                                             |
| P5    | Grafana + Loki · Trivy · axe-core · JPlag (export target)                                                                                                  |
| P6    | LTI 1.3 · Safe Exam Browser · JUnit/pytest harnesses                                                                                                       |

### 17.5 Backlog seed (copy into your tracker)

All task IDs in §5–§10, in order, with the estimates given: **P0** 7 ed · **P1** 17 ed · **P2** 22.5 ed · **P3** 27 ed · **P4** 18.5 ed · **P5** 17.5 ed. Total ≈ **110 engineer-days**, which at 3 engineers × 5 days × 14 weeks (210 available ed) leaves ~45% for meetings, review, defects and the unknown — a realistic, not optimistic, buffer. If your team is 2 people, the same 110 ed against 140 available leaves too little slack: extend to 18 weeks.

### 17.6 First week, hour by hour

| When   | Do                                                                                                           |
| ------ | ------------------------------------------------------------------------------------------------------------ |
| Mon AM | Answer the 10 open decisions (spec §24). Book the pilot lecturer, lab and date. Start the ethics submission. |
| Mon PM | P0-01 monorepo, P0-09 docs skeleton                                                                          |
| Tue    | P0-02 compose stack; P0-03 protocol package (**give this the whole day it deserves**)                        |
| Wed    | P0-04 schema + seed; P0-05 API skeleton                                                                      |
| Thu    | P0-06 auth + RBAC; P0-07 web skeleton                                                                        |
| Fri AM | P0-08 CI; branch protection                                                                                  |
| Fri PM | **M0 review.** Then: A starts P1-01 on the judge host; B/C start P2 authoring against the mocked runner.     |

---

_This plan is a contract with your future self. When a week goes badly, do not silently re-plan — move the gate, write down why, and keep the ordering intact. The ordering is the part that makes the project finish._
