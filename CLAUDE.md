# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## How a request flows

Browser → gateway (`services/gateway`) → one service. The gateway checks the JWT, removes any `x-user-*`, `x-internal-*` and `x-inter-service-*` headers the client sent, sets its own identity headers, and signs the request with HMAC. The route table is `src/modules/router/router.controller.ts`; the first matching prefix wins, so public exceptions go before the prefix they sit under.

Each service verifies the signature before anything else, then `authenticate` resolves the user through auth's `/auth/me` (cached for a few seconds by `IdentityCache`). The user id and role come from there, never from the request body.

## Rules that span services

- Services call each other directly with `buildServiceRequest`, never through the gateway. An upstream failure must surface as an error, not as zeros or an empty list.
- Prices come from the product service. Cart and order re-price; a client-sent price is ignored.
- Someone else's record returns 404, not 403. A signed-in user without the needed role gets 403.
- Order creation spans services without a shared transaction: verify addresses, deduct stock, create the order, clear the cart, and restore stock if creation fails. Stock moves are idempotent per order.
- Payment never writes orders. It publishes an event and order updates itself.
- Responses are `{ success, data }`. Pagination sits inside `data`. Money is a JSON number, so convert Prisma `Decimal` before responding.
- `frontend/src/lib/api.ts` unwraps the envelope, so `response.data` is already the inner `data`.
