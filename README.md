# Tomato Live

Backend for food-order dispatch and live rider tracking.

> Work in progress. So far: login, roles, API docs and health checks.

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
