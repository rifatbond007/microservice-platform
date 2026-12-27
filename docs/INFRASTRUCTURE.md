# Infrastructure

## Docker Compose

`infra/docker-compose.yml` runs infrastructure only (Postgres, Redis, RabbitMQ). Local dev uses `make infra-up` to start the three infra services, then `make dev-all` for the apps.

`infra/docker-compose.apps.yml` adds the whole application from images: a one-shot `migrate` job, the 10 services and the frontend. Only the frontend publishes a port.

```bash
cp infra/.env.example infra/.env   # then set the three secrets
make docker-up                     # http://localhost:8080
make docker-down
```

Create an admin after registering the account in the UI:

```bash
cd infra && docker compose -f docker-compose.yml -f docker-compose.apps.yml \
  exec -e ADMIN_EMAIL=you@example.com auth node dist/scripts/promote-admin.js
```

### Images

| Dockerfile | Builds |
|------------|--------|
| `docker/service.Dockerfile`  | any service, chosen with `--build-arg SERVICE=<name>` |
| `docker/frontend.Dockerfile` | the static site on nginx, which also proxies `/api` to the gateway |
| `docker/migrate.Dockerfile`  | syncs every Prisma schema, then exits |

Build from the repo root, or use `make docker-build-<name>` / `make docker-build-all`. CI builds all 12 on every pull request and, once every other job passes, pushes them on `main` and on `v*` tags to `ghcr.io/rifatbond007/ecommerce-microservices-platform/<name>`, tagged `latest` (main only), `sha-<commit>` and the version.

### Services

| Service    | Image                          | Host port | Notes |
|------------|--------------------------------|-----------|-------|
| postgres   | postgres:16-alpine             | 5433      | One DB `ecommerce`, schemas created at init |
| redis      | redis:7-alpine                 | 6379      | AOF + RDB persistence |
| rabbitmq   | rabbitmq:3-management-alpine   | 5672/15672 | Services declare their own exchanges and queues |

### Healthchecks

Every container has a Docker `HEALTHCHECK`. The infra services use the standard probes (`pg_isready`, `redis-cli ping`, `rabbitmq-diagnostics check_running`). The application images probe `/live`, which does not touch the database, so a database outage does not restart every service. `/health` reports dependencies.

### Topology

- Single `ecommerce-network` bridge. No segmentation.
- No resource limits or restart policies yet — see [RUNBOOK.md](RUNBOOK.md) for the production checklist.

## Postgres

- Init SQL at `infra/postgres/init-scripts/init-schemas.sql`. Runs once on first container start (volume is empty).
- The script ONLY creates schemas + the `uuid-ossp` extension. Service tables are created by `prisma db push`.

## RabbitMQ

- There is no topology file: `EventBus` declares each exchange and queue when a service connects.
- See [ARCHITECTURE.md](ARCHITECTURE.md#rabbitmq) for the exchange/routing-key contract.

## Redis

- Bound to all interfaces (`bind 0.0.0.0`). No auth. Acceptable for local dev only — see [RUNBOOK.md](RUNBOOK.md) for production.
- AOF + RDB persistence (`appendonly yes`, `save 900 1`, etc.).
- `allkeys-lru` eviction. Sessions must not evict; if you add large cache entries, consider separate Redis instances.

## Environment variables

The contract lives in `services/<name>/.env.example` per service. The Makefile's `setup-%` target copies `.env.example` → `.env` if missing. CI exports the same keys via workflow `env:`.

### Service-level variables (gateway + 9 services)

| Variable | Default | Notes |
|----------|---------|-------|
| `PORT`                          | per-service | |
| `SERVICE_NAME`                  | per-service | appears in logs |
| `NODE_ENV`                      | development | |
| `DATABASE_URL`                  | `postgresql://postgres:postgres@localhost:5433/ecommerce?schema=<schema>` | |
| `REDIS_URL`                     | `redis://localhost:6379` | gateway uses `REDIS_HOST`/`REDIS_PORT` instead |
| `RABBITMQ_URL`                  | `amqp://localhost:5672` | only services that use it |
| `RABBITMQ_EXCHANGE`             | `ecommerce.events` or `product.events` | per service |
| `JWT_SECRET`                    | `change-me-in-production` | shared across services |
| `JWT_REFRESH_SECRET`            | `change-me-too` | auth service only |
| `JWT_EXPIRES_IN` / `JWT_REFRESH_EXPIRES_IN` | `15m` / `7d` | |
| `CORS_ORIGIN`                   | `http://localhost:5173` | gateway is the only CORS-enforcing layer |
| `FRONTEND_URL`                  | `http://localhost:5173` | used for redirects + emails |
| `TAX_RATE`                      | `0.10` | cart + order |
| `ADMIN_EMAIL`                   | empty | read only by auth's `promote-admin` script, which needs a verified email (`ALLOW_UNVERIFIED=true` skips that for an account you just registered); registering never grants admin |
| `ALLOW_MOCK_PAYMENTS`           | `false` | payment only. In production checkout returns 503 unless this is `true` |
| `STRIPE_SECRET_KEY`             | empty | not used to charge cards yet |
| `STRIPE_WEBHOOK_SECRET`         | `whsec_replace_in_production` | required to verify signatures |
| `STRIPE_PUBLISHABLE_KEY`        | empty | |
| `EMAIL_HOST`/`EMAIL_USER`/`EMAIL_PASS`/`EMAIL_FROM`/`EMAIL_PORT`/`EMAIL_SECURE` | empty | SMTP — when empty, no SMTP send attempted |
| `RATE_LIMIT_WINDOW_MS`          | `900000` (15 min) | gateway is `60000` (1 min) |
| `RATE_LIMIT_MAX_REQUESTS`       | `100` | gateway is `600` |
| `LOG_LEVEL`                     | `info` | winston |

### Docker Compose env

`infra/docker-compose.yml` declares a small set of defaults. Override via `.env` in the `infra/` directory or shell env.

```bash
# infra/.env (not committed)
JWT_SECRET=...
JWT_REFRESH_SECRET=...
STRIPE_SECRET_KEY=...
STRIPE_WEBHOOK_SECRET=...
ADMIN_EMAIL=admin@ecommerce.local
ADMIN_PASSWORD=...
EMAIL_HOST=...
EMAIL_PORT=587
EMAIL_USER=...
EMAIL_PASS=...
EMAIL_FROM=...
```

## Production checklist (not done today)

- [ ] Pin all images by digest (not `alpine`).
- [ ] Run as non-root in every container.
- [ ] Add `read_only: true` and `cap_drop: ALL` to infrastructure containers.
- [ ] Add `restart: unless-stopped` to infrastructure containers.
- [ ] Add `mem_limit` / `cpus` per infrastructure container.
- [ ] Move Postgres secrets into Docker secrets.
- [ ] Add a TLS-terminating reverse proxy in front of the gateway.
- [ ] Enable RabbitMQ heartbeat + dead-letter queues.
- [ ] Backups (see [RUNBOOK.md](RUNBOOK.md)).
- [ ] Resource limits in production docker-compose override.