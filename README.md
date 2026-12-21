# Tomato Live

Backend for food-order dispatch and live rider tracking.

> Work in progress. So far the repo has the project scaffold and a health endpoint.

## Setup

Requires Node.js 24+ and pnpm 10.

```bash
pnpm install
cp .env.example .env
pnpm dev
curl http://localhost:3000/health
```

## Scripts

| Command          | Purpose                     |
| ---------------- | --------------------------- |
| `pnpm dev`       | Run with reload             |
| `pnpm build`     | Compile to `dist/`          |
| `pnpm start`     | Run the compiled app        |
| `pnpm test`      | Run tests                   |
| `pnpm lint`      | Lint                        |
| `pnpm typecheck` | Type-check without emitting |
| `pnpm format`    | Format with Prettier        |

## AI usage

I used Claude Code while building this project.
