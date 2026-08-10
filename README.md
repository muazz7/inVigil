# Invigil

**Secure lab assessment platform.** Students write and run code in a locked-down
browser workspace; every action is recorded, tamper-evidently, and summarised
for the teacher after the exam.

Build documentation: [`Invigil-Development-Plan-v1.md`](Invigil-Development-Plan-v1.md).
Current phase: **Phase 0 — Foundations (M0)**.

---

## Quick start

Prerequisites: **Node 22**, **pnpm 9**, **Docker** (Desktop on Windows/macOS).

```bash
pnpm install                    # install the workspace
cp .env.example .env            # dev config; every value is validated at boot
pnpm dev:up                     # Postgres, Redis, MinIO, Adminer
pnpm db:generate                # Prisma client
pnpm --filter @invigil/db migrate:deploy
pnpm db:seed                    # demo dataset
pnpm dev                        # API on :4000, web on :3000
```

Open <http://localhost:3000> and sign in. Every seeded account uses the password
`Invigil!2026`:

| Account                                            | Role                           |
| -------------------------------------------------- | ------------------------------ |
| `admin@invigil.test`                               | Administrator                  |
| `teacher@invigil.test`                             | Teacher (owns the demo course) |
| `invigilator@invigil.test`                         | Invigilator                    |
| `student1@invigil.test` … `student40@invigil.test` | Students                       |

`pnpm db:reset && pnpm db:seed` rebuilds the database from scratch at any time.

## Ports

| Port        | Service                    |
| ----------- | -------------------------- |
| 3000        | Web (Next.js)              |
| 4000        | API (NestJS + Fastify)     |
| 4001        | Realtime gateway (Phase 3) |
| 5432        | PostgreSQL 16              |
| 6379        | Redis 7                    |
| 9000 / 9001 | MinIO S3 API / console     |
| 8081        | Adminer                    |

## Repository layout

```
apps/
  web/         Next.js 15 — student workspace, teacher console, dashboard, replay
  api/         NestJS 11 + Fastify — auth, exams, sessions, submissions, reports
  gateway/     realtime ingest & fan-out                       (Phase 3)
  judge/       queue consumer, warm pool, sandbox runner        (Phase 1)
packages/
  protocol/    ⭐ shared types, Zod schemas, event catalogue, error codes
  db/          Prisma schema, migrations, seed
  analysis/    feature extraction + integrity index             (Phase 4)
  fixtures/    synthetic event streams                          (Phase 4)
infra/
  compose/     dev + prod compose files
  docker/      production Dockerfiles
docs/
  adr/         architecture decision records
  runbooks/    exam-day and incident procedures
```

## Common commands

```bash
pnpm typecheck                  # tsc across the workspace
pnpm lint                       # ESLint
pnpm test                       # unit tests (Vitest)
pnpm build                      # build every package and app

pnpm dev:up / dev:down / dev:nuke   # dev datastores (nuke drops volumes)
pnpm db:reset && pnpm db:seed       # clean database with demo data
pnpm --filter @invigil/db studio    # Prisma Studio
```

## Where the important things live

- **The event catalogue** — every action the platform can observe, defined once:
  [`packages/protocol/src/events.ts`](packages/protocol/src/events.ts). This is
  §2.1 of the development plan in code.
- **The report contract** — the shape of the Session Activity Report:
  [`packages/protocol/src/integrity.ts`](packages/protocol/src/integrity.ts).
- **Lockdown policy** — what an exam may do to the browser:
  [`packages/protocol/src/lockdown.ts`](packages/protocol/src/lockdown.ts).
- **Decisions and their reasons** — [`docs/adr/`](docs/adr/).

## Platform note

The Phase 1 judge needs **gVisor** and **isolate**, which are Linux-only. On a
Windows or macOS workstation, run the judge under WSL2 or a Linux VM; see
[`docs/runbooks/judge-host.md`](docs/runbooks/judge-host.md). Everything in
Phase 0 and Phase 2 runs natively on any platform.
