# ByteBudget Development & Operations Guide

General project overview and initial install steps live in [README.md](../README.md). This guide covers environment keys, runtime safeguards, checks, and deployment notes.

## 1. Environment Variables (Keys Only — Never Commit Values)

### Backend (`server/.env` locally; Render Environment in production)
| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `MONGO_URI` | **Yes** | MongoDB connection string (local `mongodb://127.0.0.1:27017/bytebudget` vs Atlas in prod). Server exits on startup if missing. |
| `JWT_SECRET` | **Yes** | Secret key for signing/verifying 30-day JWTs. Server exits on startup if missing. Use separate secrets for local and prod. |
| `PORT` | No | Express listen port (`5000` default). |
| `NODE_ENV` | Recommended | `development` locally; `production` on Render (enables strict CORS origin checking). |
| `CLIENT_URL` | Prod recommended | Comma-separated allowed frontend origins (e.g. Netlify URL). `http://localhost:5173`, `127.0.0.1:5173`, `https://bytebudget-tracker.netlify.app`, and `https://*.netlify.app` are already included in `server.js`. |
| `TELEGRAM_BOT_TOKEN` | Optional | BotFather API token for long polling. Omit to disable bot polling; **never run two pollers with the same token simultaneously**. |
| `ENABLE_TELEGRAM_BOT` | Optional | Polling guard flag. Outside production (`NODE_ENV !== 'production'`), polling stays off unless set to `true` (use a dedicated dev bot token locally). In production (`NODE_ENV === 'production'`), polling starts automatically unless set to `false`. |

### Frontend (`client/.env` locally; Netlify build env in production)
| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `VITE_API_URL` | Recommended | API base URL (defaults to `http://localhost:5000/api` if omitted). Set to deployed backend `/api` URL in production builds. |

## 2. Local Runtime Order & Bot Safeguard

1. Start local MongoDB targeting `./server_db` (do not delete `server_db/`).
2. Start backend (`npm --prefix server run dev` or `node server/server.js`) — confirm `MongoDB Connected: 127.0.0.1` and health endpoint `GET http://localhost:5000/health` returns `database: "connected"`.
3. Start frontend (`npm --prefix client run dev`) — opens `http://localhost:5173`.
4. **Telegram polling rule:** Keep `TELEGRAM_BOT_TOKEN` active in only **one** running backend environment at a time to avoid `409 Conflict` / polling errors (`[Telegram Polling Error]`).

## 3. Automated Checks vs. Manual Verification

There is **no frontend test suite** and no `test` script in `package.json`, though backend unit tests using Node's built-in `node:test` runner live under `server/tests/`. Distinguish static/unit checks from manual runtime testing:

### Automated Checks (Tests, Lint, Build, Syntax)

```bash
node --test server/tests/telegramT1.test.js server/tests/telegramT2.test.js server/tests/telegramT3.test.js server/tests/telegramT4.test.js server/tests/telegramT5.test.js
npm --prefix client run lint
npm --prefix client run build
node --check server/server.js
```

For Windows PowerShell, also run `node --check <path>` on any modified file under `server/`.

### Manual Runtime Verification Checklist

1. **Health & DB:** `GET /health` returns HTTP `200` with `{ status: "ok", database: "connected" }`.
2. **Auth & Session:** Register a clearly marked test account or log in with a local test user → confirm `/dashboard` renders stats/charts/recent transactions → reload browser (persists session via `/api/auth/me`) → sign out (clears token, redirects to `/login`, `/dashboard` redirects back to `/login`).
3. **Profile & Preferences:** In `/settings`, update display name (`PUT /api/auth/profile`), update `monthlyBudget` / `savingsGoal` / `currency` / `theme` (`PUT /api/auth/preferences`), reload page, and verify updated name, currency formatting, and theme persist.
4. **Transaction Lifecycle & Categories:** Create an expense (including `Investments` → `Mutual Fund SIP`, verifying `budgetCategory: "Savings/Investment"`), create an income entry (`Salary` vs `Refund / Cashback`), edit an existing or legacy transaction, delete a test transaction, and verify category filters, `Reports.jsx`, and `BudgetGauge.jsx`.
5. **Debt CRUD & Manual EMI Simulation:** Create a debt (`POST /api/debts`), edit its fields (`PUT /api/debts/:id`), toggle `automateEMI`, run **Trigger EMI** (`POST /api/transactions/automate-emi`) to confirm `emisPaid` increments and a `Bills` / `Need` expense is recorded, then delete the test debt (`DELETE /api/debts/:id`).
6. **Subscription CRUD:** Create monthly and yearly subscriptions (`POST /api/subscriptions`), edit amount/cycle/active status (`PUT /api/subscriptions/:id`), verify UI active/inactive totals, and delete a test subscription (`DELETE /api/subscriptions/:id`).
7. **Subscription Scheduler & Duplicate Prevention ([cron/scheduler.js](../server/cron/scheduler.js)):** Run only a single backend instance (no distributed lock exists). With an active test subscription whose `nextDueDate <= now`, verify `processRecurringItems()` creates one `Subscription Renewal: <name>` expense (`budgetCategory: "Want"`) and advances `nextDueDate` by 1 month/year so a subsequent run skips it without duplicating; verify inactive (`isActive: false`) subscriptions are ignored.
8. **Telegram Bot (when token is enabled):** Generate 5-minute code in Settings (`/settings`) → send `/link <CODE>` → test `/balance`, `/recent`, and NL messages (`Spent 150 on lunch`, `Invested 1000 in SIP`) → confirm transaction appears on dashboard → test `/unlink`.

## 4. Production Deployment Notes

- **Netlify Frontend:** Serves SPA from `client/dist` with [client/public/_redirects](../client/public/_redirects) (`/* /index.html 200`); `VITE_API_URL` is baked into the bundle at build time (hosted Netlify dashboard env vars cannot be audited from local files).
- **Render Backend:** Deploying `main` runs `server/server.js` with Atlas `MONGO_URI`, `NODE_ENV=production`, `JWT_SECRET`, and `CLIENT_URL=https://bytebudget-tracker.netlify.app`. Check `/health` after deploy to verify Atlas connectivity.
