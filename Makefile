COMPOSE := docker compose -f infra/compose/docker-compose.dev.yml

.PHONY: dev dev-down dev-nuke logs db-reset seed check

## Bring the full dev stack up (datastores only; run apps with pnpm dev)
dev:
	$(COMPOSE) up -d
	@echo "postgres :5432  redis :6379  minio :9000 (console :9001)  adminer :8081"

dev-down:
	$(COMPOSE) down

dev-nuke:
	$(COMPOSE) down -v

logs:
	$(COMPOSE) logs -f

db-reset:
	pnpm db:reset && pnpm db:seed

## What CI runs, locally
check:
	pnpm typecheck && pnpm lint && pnpm test
