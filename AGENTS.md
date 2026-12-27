# AGENTS.md — E-Commerce Microservices

## Quick start

```bash
make infra-up        # PostgreSQL:5433, Redis:6379, RabbitMQ:5672/15672
make setup           # npm install + prisma generate + db push (all services, copies .env.example→.env)
make dev-all         # all 10 services concurrently (ts-node-dev hot-reload)
```

One service: `make dev-auth` (replace auth) or `npm run dev:auth`. Node >=20, npm >=10.

## Commands

Each `services/<name>/`:
```
npm run dev|build|test|test:watch|test:coverage|lint|lint:fix|prisma:generate|prisma:migrate|prisma:push
```
Root: `npm run dev:<name>` (auth|gateway|user|product|cart|order|payment|notification|search|admin) or `dev:all`. `npm run build|test|lint` runs all workspaces.

Make targets: `infra-up|down`, `setup|test|lint|build` (with `-<name>` suffix for single), `dev-all`, `clean`.

## Services

10 Express microservices, shared PostgreSQL via schemas, Redis (cache/sessions), RabbitMQ (async events).

| Service | Port | DB Schema | Auth |
|---------|------|-----------|------|
| gateway | 3000 | gateway | - |
| auth | 3001 | auth | No |
| user | 3002 | user_service | Yes |
| product | 3003 | product_service | No |
| cart | 3004 | cart_service | Yes |
| order | 3005 | order_schema | Yes |
| payment | 3006 | payment_service | Yes |
| notification | 3007 | notification_service | Yes |
| search | 3008 | search_service | No |
| admin | 3009 | admin_service | Yes |

Gateway proxies via `http-proxy` — routes map prefix→service (e.g., `/api/v1/products` → product:3003). Routes table in `src/modules/router/router.controller.ts`.

Prisma schemas exist in all 10 services. Init SQL at `infra/postgres/init-scripts/init-schemas.sql` creates all schemas.

## Structure

```
src/{index.ts,app.ts,config/,routes/,middleware/,repositories/,utils/}
src/modules/<feature>/{controller,service,route,validator,types,index}.ts
tests/
prisma/schema.prisma
```

Import alias: `@/*` → `src/`. Error format: `{ success: false, error: { code, message, details? } }` using `AppError(statusCode, errorCode, message)`.

## Shared packages

`packages/*` are npm workspaces compiled to `dist/`; services import the build output. After editing one, run `npm run build:packages`.

- `@ecommerce/common` — errors, response helpers
- `@ecommerce/inter-service` — HMAC signing (`buildServiceRequest`), verification middleware, `IdentityCache`
- `@ecommerce/events` — `EventBus` over RabbitMQ
- `packages/tsconfig` — base tsconfig

## Prisma

Each service generates its client into its own `node_modules/@prisma/<name>` and imports `@prisma/<name>`. `npm install` prunes and then regenerates all of them (root `postinstall`). After a schema edit: `npm run prisma:generate`, then `make db-<name>`.

## Tests

- Jest + ts-jest, `tests/` dir, `**/*.test.ts`
- Inline `jest.mock()` at module level, dynamic `await import()` inside `it()`
- 6 services have `tsconfig.test.json` (extends tsconfig, `strict: false`): auth, user, cart, payment, notification, search. Missing: gateway, product, order, admin.
- **Unit tests mock the DB layer** — no Postgres needed locally for `npm run test`. CI does spin up Postgres+Redis for integration checks.
- Test one file: `npm run test -- --testPathPattern="auth.service.test.ts"` (from service dir)
- `node scripts/flow-test.mjs` walks selling, buying, paying and shipping through a running stack.

## Frontend

`frontend/` — Vite+React 18 . `npm run dev` on `:5173`. Build: `tsc && vite build`. Vite proxies `/api` → `localhost:3000` (gateway).

Frontend has its own `package-lock.json` (not part of npm workspaces). Separate `npm ci` / `npm install` needed.

Tech: react-router-dom, Zustand, Tailwind, shadcn/ui (Radix), Axios, framer-motion.

## CI

`.github/workflows/ci.yml` runs on push/PR to main and on `v*` tags: lint, typecheck, test, frontend and api-test, then `images.yml`, which builds 12 images and pushes them to GHCR on main and tags.

## RabbitMQ

The event table (exchange, key, producer, consumers) is in `docs/ARCHITECTURE.md#rabbitmq`. Publish after the DB commit; a failed publish must not fail the request.

## Docker

`docker/service.Dockerfile` builds any service (`--build-arg SERVICE=<name>`, context = repo root). A new workspace needs its `package.json` added to the `manifests` stage, or `npm ci` fails. `infra/docker-compose.apps.yml` runs the full stack; `make docker-up`.

## Misc

- Payments are mock only. In production `/payments/process` returns 503 unless `ALLOW_MOCK_PAYMENTS=true`.
- All services have `.env.example`; `make setup` copies it to `.env` if missing.
- `scripts/seed.sh` registers an account and promotes it to admin. Registration itself never grants admin.
