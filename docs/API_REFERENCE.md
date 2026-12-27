# API reference

The platform exposes REST endpoints through the gateway at `http://localhost:3000/api/v1`. Per-service Swagger UIs are linked from `GET /docs` on the gateway. See [SERVICE_LIST.md](SERVICE_LIST.md) for the endpoint catalog and this file for contracts that apply everywhere.

## Conventions

### Versioning

- All endpoints are under `/api/v1`. The `v1` is a literal prefix, not derived.
- When breaking a contract, add a new prefix (`/api/v2`) and keep the old alive for the deprecation window.

### Authentication

```
Authorization: Bearer <jwt-access-token>
```

Endpoints that require auth return `401 Unauthorized` when missing or invalid, `403 Forbidden` when role doesn't allow.

### Query parameters

| Param        | Used for                          | Notes |
|--------------|-----------------------------------|-------|
| `limit`      | list endpoints                    | default `20` (`10` for orders, payments and reviews), max `100` |
| `page`       | list endpoints                    | 1-based, paired with `limit`; orders, payments and notifications take `offset` instead |
| `sort`       | products, search                  | products: `newest`, `price_asc`, `price_desc`, `popular`, `rating`; search: `relevance`, `newest`, `price_asc`, `price_desc` |
| `q`          | search endpoints                  | full-text query |
| `categoryId` | product list                      | filter |
| `brandId`    | product list                      | filter |

### Pagination

```json
{ "success": true, "data": { "products": [...], "pagination": { "page": 2, "limit": 20, "total": 123, "totalPages": 7 } } }
```

### Idempotency

There is no `Idempotency-Key` header. Submitting the same cart twice at once creates one order (the second gets `409`), and an order can only be paid once.

### Errors

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Email is required"
  }
}
```

Common codes: `VALIDATION_ERROR`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `RATE_LIMIT_EXCEEDED`, `INTERNAL_ERROR`.

## Auth flow

```
Client                  Gateway                Auth Service
  │ POST /api/v1/auth/login (email, password)             │
  ├──────────────────────►│ ───────────────────────────────►│
  │                       │                                │ bcrypt.verify, JWT mint
  │                       │ ◄───────── { user, tokens }    │
  │ ◄──── { user, tokens: { accessToken, refreshToken } } │
```

Outside development, `register` returns only `{ user }`; tokens come from `login` once the email is verified.

Subsequent calls:

```
Client                  Gateway
  │ GET /api/v1/carts                                    │
  ├──────────────────────►│ verify JWT                     │
  │                       │ forward x-user-id              │
  │                       │ proxy → cart service           │
  │ ◄─────────────────────┤                                │
```

Refresh:

```
Client                  Auth Service
  │ POST /api/v1/auth/refresh (refreshToken)             │
  ├──────────────────────────────────────────────────────►│
  │ ◄───── { accessToken, refreshToken } ─────────────────│
```

On `401` from any request, the frontend's interceptor attempts a single refresh; concurrent failed requests share the same `refreshToken` POST and wait for the new access token.

## Pagination and filters — product list

`GET /api/v1/products?limit=20&page=1&categoryId=...&brandId=...&sort=newest&minPrice=10&maxPrice=500`

Response:

```json
{
  "success": true,
  "data": {
    "products": [ { "id": "…", "name": "…", "basePrice": 49.99 } ],
    "pagination": { "page": 1, "limit": 20, "total": 123, "totalPages": 7 }
  }
}
```

## Cart → order flow

```
1. POST /api/v1/carts/init                     → cart created/loaded
2. POST /api/v1/carts/items                    → add product
3. POST /api/v1/orders  { cartId, shippingAddressId, billingAddressId }
                                               → stock deducted, order created, cart cleared
4. POST /api/v1/payments/process { orderId, paymentMethod }
                                               → mock provider settles at once: status completed or failed
5. Payment publishes an event → order updates its own status
```

## Webhooks

### Stripe

```
POST /api/v1/webhooks/stripe
Stripe-Signature: t=<ts>,v1=<hex-sha256>

<event JSON>
```

The payment service verifies the HMAC against `STRIPE_WEBHOOK_SECRET`. The raw body is captured before `express.json()` runs. Signature failures return `400`.

## Versioning history

- `v1` — current.
