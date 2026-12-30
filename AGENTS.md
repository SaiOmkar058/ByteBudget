# ByteBudget Agent Instructions

Stack: React 19 + Vite SPA (`client/`) ↔ Express 5 + Mongoose API (`server/`) ↔ MongoDB + Telegram Bot (`node-telegram-bot-api`).
Workflow: ChatGPT handles planning/specs; Google Antigravity handles inspection, edits, commands, and verification.

## Hard Invariants (Never Violate)

- **Database Separation:** Local dev uses Local MongoDB (`127.0.0.1` via `server/.env`); production uses MongoDB Atlas (via Render env). Never point local scripts at Atlas unless explicitly requested, and never write local DB config for production.
- **Data Preservation:** Never drop collections, reset databases, or run destructive queries (`deleteMany`) against user/production data.
- **Migration Safety (`server/migrate.js`):**
  - Never execute `server/migrate.js` without explicit user approval (`migrate.js` runs `deleteMany({})` on destination `users` and `transactions` before copying from `ATLAS_URI`; see [docs/DATABASE.md](docs/DATABASE.md)).
  - Always verify exact source (`ATLAS_URI`) and destination (`MONGO_URI`) database names before execution.
  - Confirm the destination database contains no data that needs preservation before running.
  - Never use production as the migration destination.
- **Secrets & Env Safety:** Never print, hardcode, or commit `.env` values, `MONGO_URI`, `JWT_SECRET`, `TELEGRAM_BOT_TOKEN`, or `server_db/` files. Keep `TELEGRAM_BOT_TOKEN` server-only.
- **Single Telegram Polling Guard:** Never run two instances polling the same `TELEGRAM_BOT_TOKEN` concurrently (Telegram API rejects dual `getUpdates` pollers).
- **Auth & CORS Preservation:** Do not alter `bcryptjs` hashing/JWT auth logic without verified evidence. Keep `AuthContext` loading gate (`loading` finishes `/auth/me` before `PublicRoute`/`ProtectedRoute` redirects) and `api.js` `401` handling intact. Keep production CORS allowlist (`https://bytebudget-tracker.netlify.app`, `*.netlify.app`, `CLIENT_URL`).
- **Route Ordering Rule:** In `server/routes/transactions.js`, keep static routes (especially `POST /automate-emi`) declared **before** `/:id` parameterized routes.
- **Category & Budget Compatibility:** Preserve legacy category aliases (`Food`, `Bills`, `Investment`, `Others`) in `client/src/utils/categories.js` and automatic `Investments` → `Savings/Investment` classification across UI, API, and Telegram parser.

## Verification Commands

- Frontend lint: `npm --prefix client run lint`
- Frontend build: `npm --prefix client run build`
- Backend syntax check: `node --check server/server.js` (and modified server modules)
- **Automated Tests:** Backend Telegram Assistant unit/regression tests use Node.js's built-in `node:test` runner across 5 files (`server/tests/telegramT1.test.js`, `server/tests/telegramT2.test.js`, `server/tests/telegramT3.test.js`, `server/tests/telegramT4.test.js`, `server/tests/telegramT5.test.js`). Run the complete suite with: `node --test server/tests/telegramT1.test.js server/tests/telegramT2.test.js server/tests/telegramT3.test.js server/tests/telegramT4.test.js server/tests/telegramT5.test.js`. No frontend test suite or `test` script in `client/package.json` / `server/package.json` exists. Always distinguish unit/syntax/lint/build checks from manual/runtime verification.

## Documentation Map (Read On Demand)

- System boundaries, auth lifecycle, classification, cron & bot pipeline: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- REST endpoints, payloads, rate limits & Telegram commands: [docs/API.md](docs/API.md)
- Mongoose schemas, indexes, category aliases & DB safety: [docs/DATABASE.md](docs/DATABASE.md)
- Env variable keys, local/prod ops & smoke-test checklist: [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md)
- UI redesign phases, completed milestones & upcoming requirements: [docs/ROADMAP.md](docs/ROADMAP.md)
