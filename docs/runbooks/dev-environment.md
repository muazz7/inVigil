# Runbook — development environment

## Bring it up

```bash
pnpm install
cp .env.example .env
pnpm dev:up
pnpm db:generate && pnpm --filter @invigil/db migrate:deploy && pnpm db:seed
pnpm dev
```

Target from P0-02: **fresh clone to a running stack in under 5 minutes.** If it
takes longer, that is a defect — time it and fix it.

## Verify it works

```bash
curl http://localhost:4000/healthz      # {"status":"ok",...}
curl http://localhost:4000/readyz       # postgres + redis both ok
curl -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"teacher@invigil.test","password":"Invigil!2026"}'
```

Then open <http://localhost:3000/login>.

## Common problems

**`Command "dotenv" not found`** — run `pnpm install` from the repo root, not
from inside a package.

**Prisma reports a failed migration (P3009)** — the dev database is in a
half-applied state. Drop and rebuild:

```bash
docker exec invigil-postgres psql -U invigil -d invigil \
  -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
pnpm --filter @invigil/db migrate:deploy && pnpm db:seed
```

**`Missing field 'negated' on ScannerOptions.sources`** — `tailwindcss` and
`@tailwindcss/postcss` have drifted to different versions. Pin both to the same
version in `apps/web/package.json`, reinstall, and delete `apps/web/.next`.

**Every API request returns `INTERNAL`, logs show
`Cannot read properties of undefined`** — the API was started with a compiler
that does not emit decorator metadata. It must run via `nest start --builder swc`
(see ADR 0003), not `tsx`.

**Port already in use** — the fixed ports are listed in `README.md`. Change them
in `infra/compose/docker-compose.dev.yml` _and_ `.env` together, and update the
README table.

## Reset everything

```bash
pnpm dev:nuke     # stops containers and drops volumes — all local data is lost
pnpm dev:up
pnpm --filter @invigil/db migrate:deploy && pnpm db:seed
```
