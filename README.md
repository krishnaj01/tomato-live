# Tomato Live

Backend for food-order dispatch and live rider tracking.

> Work in progress. So far: login and roles, orders with a status state machine, the payment webhook, API docs and health checks.

## Setup

Requires Node.js 24+, pnpm 10, and any reachable Postgres and Redis.

```bash
pnpm install
cp .env.example .env   # then fill in the blanks
pnpm migrate
pnpm seed
pnpm dev
```

Then open http://localhost:3000/docs. `GET /ready` shows whether Postgres and Redis are reachable.

`pnpm seed` creates `customer@tomato.test`, `restaurant@tomato.test`, `rider@tomato.test` and
`admin@tomato.test`, all with the password in `SEED_PASSWORD`.

Tests use the databases from `.env`, inside a temporary Postgres schema that is dropped afterwards.

## Orders

Customers place orders with `POST /api/orders` and an `Idempotency-Key` header:

```json
{
  "restaurant_id": "…",
  "items": [{ "name": "Paneer roll", "quantity": 2, "unit_price": 120 }],
  "delivery": { "lat": 12.98, "lng": 77.6 }
}
```

The server computes `total` from the items. Clients set item prices, because this is a mock with
no menus. Retrying with the same key and body returns the original order with status 200; the same
key with a different body returns 409.

Orders move PLACED → ACCEPTED → READY → PICKED_UP → DELIVERED through
`POST /api/orders/:id/status`. Anything else returns 409 `INVALID_TRANSITION`.

| Move                           | Who                           |
| ------------------------------ | ----------------------------- |
| PLACED → ACCEPTED              | Payment, restaurant or admin  |
| ACCEPTED → READY               | Restaurant or admin           |
| READY → PICKED_UP              | Assigned rider or admin       |
| PICKED_UP → DELIVERED          | Assigned rider or admin       |
| Cancel from PLACED or ACCEPTED | Customer, restaurant or admin |
| Cancel from READY or PICKED_UP | Admin                         |

## Payments

`POST /api/payments/webhook` takes events signed with
`X-Signature: t=<unix seconds>,v1=<hex HMAC-SHA256(secret, "<t>.<raw body>")>`.

- A successful payment marks the order paid and moves it from PLACED to ACCEPTED. A restaurant
  accepting it again afterwards succeeds without changing anything; accepting before payment
  returns 409 `PAYMENT_REQUIRED`.
- Rejected with 401: a bad signature, or a timestamp more than `WEBHOOK_TOLERANCE_SECONDS` away.
- Rejected with 409: the exact same signed request sent twice.
- A retry of an event with a new signature is acknowledged with outcome `duplicate` and has no
  effect.
- Rejected with 422: an unknown order, or an amount different from the order total.

## Test hooks

With `EVAL_HOOKS_ENABLED=true`, `POST /api/eval/actors` creates riders, restaurants and customers
near a point and returns a token for each. They have no password. Without the flag the route does
not exist.

## Scripts

| Command          | Purpose                     |
| ---------------- | --------------------------- |
| `pnpm dev`       | Run with reload             |
| `pnpm build`     | Compile to `dist/`          |
| `pnpm start`     | Run the compiled app        |
| `pnpm migrate`   | Apply database migrations   |
| `pnpm seed`      | Create demo logins          |
| `pnpm test`      | Run tests                   |
| `pnpm lint`      | Lint                        |
| `pnpm typecheck` | Type-check without emitting |
| `pnpm format`    | Format with Prettier        |

## AI usage

I used Claude Code while building this project.
