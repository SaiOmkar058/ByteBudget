# ByteBudget Architecture

System rules live in [AGENTS.md](../AGENTS.md). Endpoint contracts live in [API.md](API.md); schemas in [DATABASE.md](DATABASE.md).

## 1. Deployment & Runtime Topology

| Layer | Local Development | Production |
| :--- | :--- | :--- |
| Frontend (`client/`) | Vite dev server (`http://localhost:5173`) | Netlify static hosting (`https://bytebudget-tracker.netlify.app` + `client/public/_redirects` SPA rule) |
| Backend (`server/`) | Express 5 (`http://localhost:5000`) | Render Web Service (`CLIENT_URL` allowlist configured in Render env) |
| Database | Local MongoDB (`127.0.0.1`) | MongoDB Atlas (hosted cluster; details external to repo) |
| Bot Integration | `node-telegram-bot-api` long polling when `TELEGRAM_BOT_TOKEN` is set | Only runs if `TELEGRAM_BOT_TOKEN` is configured (must not double-poll with local) |

Startup enforcement ([server/server.js](../server/server.js), [server/config/db.js](../server/config/db.js)):
- Exits immediately (`process.exit(1)`) if `MONGO_URI` or `JWT_SECRET` is missing/blank.
- Retries MongoDB connection up to 5 times (`3s–15s` delay) and exits (`process.exit(1)`) if all attempts fail.

## 2. Frontend Routing & Auth Lifecycle

- **Entry & Routing ([client/src/App.jsx](../client/src/App.jsx)):**
  - Open: `/` (`Landing`, renders login/register vs "Go to Dashboard" from `user` context).
  - `PublicRoute` (`/login`, `/register`): waits for `loading === false`, redirects authenticated users to `/dashboard`.
  - `ProtectedRoute` wrapped in `Layout` (`Sidebar` + `TopBar` + `<Outlet />`): `/dashboard`, `/transactions`, `/expenses`, `/expenses/add`, `/income`, `/income/add`, `/reports`, `/settings`, `/salary-calculator`, `/subscriptions`, `/debts`.
  - Unknown `*` routes redirect to `/`.
- **Session Initialization ([client/src/contexts/AuthContext.jsx](../client/src/contexts/AuthContext.jsx)):**
  - On mount, reads `localStorage.getItem('token')`; if present, calls `GET /api/auth/me`, stores user + syncs `preferences` (`monthlyBudget`, `savingsGoal`, `currency`, `theme` on `document.body`), or removes invalid token and sets `user = null` before setting `loading = false`.
- **HTTP Client ([client/src/services/api.js](../client/src/services/api.js)):**
  - Uses `import.meta.env.VITE_API_URL || 'http://localhost:5000/api'`.
  - Request interceptor attaches `Authorization: Bearer <token>`.
  - Response interceptor clears `token` on `401` and redirects to `/login` unless `window.location.pathname` is in `['/login', '/register', '/']`.

## 3. Categorization & Financial Classification

Defined in [client/src/utils/categories.js](../client/src/utils/categories.js) and used by `Dashboard`, `Expenses`, `Income`, `Transactions`, `Reports`, and `BudgetGauge`:
- **Expenses (18 parent categories):** Include subcategories for `Food & Dining`, `Transport`, `Housing & Rent`, `Bills & Utilities`, `Shopping`, `Healthcare`, `Subscriptions`, and `Investments` (`Mutual Fund SIP`, `Stocks`, `ETFs`, `Fixed Deposit (FD)`, `Recurring Deposit (RD)`, `PPF`, `NPS`, `Gold`, `Other Investments`).
- **Legacy Aliases (`normalizeCategory`):** `'Food'` → `'Food & Dining'`, `'Bills'` → `'Bills & Utilities'`, `'Investment'` → `'Investments'` (or `'Investment Returns'` when `type === 'income'`), `'Others'` → `'Other'`.
- **Budget Classification (`Need` / `Want` / `Savings/Investment`):**
  - `Investments` (or legacy `Investment`) defaults to `Savings/Investment` in both UI (`getDefaultBudgetCategory`) and backend `createTransaction`.
  - `BudgetGauge.jsx` renders 50/30/20 rings for the current month using `transactions` filtered by `budgetCategory` (`Need`, `Want`, `Savings/Investment`) with divide-by-zero protection when monthly income is `0`.
  - `Reports.jsx` separates investment outflows (`isInvestmentCategory` or `budgetCategory === 'Savings/Investment'`) from total expenses and distinguishes earned income (`isEarnedIncome`) from adjustments (`Refund / Cashback`, `Reimbursement`, passive/investment inflows).

## 4. Background Automation & Telegram Flow

- **Subscription Scheduler ([server/cron/scheduler.js](../server/cron/scheduler.js)):** `node-cron` runs daily at `0 0 * * *`, creates `expense` transactions (`budgetCategory: 'Want'`) for active due `Subscription` records (`nextDueDate <= now`), and advances `nextDueDate` by 1 month or 1 year.
- **EMI Simulation (`automateEMIDeductions` in [transactionController.js](../server/controllers/transactionController.js)):** Manual trigger (`POST /api/transactions/automate-emi`) for debts with `automateEMI: true` and `emisPaid < totalEMIs`; creates `expense` transactions (`category: 'Bills'`, `budgetCategory: 'Need'`) and increments `emisPaid`.
- **Telegram Bot ([telegramBot.js](../server/services/telegramBot.js), [telegramParser.js](../server/services/telegramParser.js)):**
  - Single-instance long polling (`botInstance && isPollingActive`); gracefully stopped on `SIGINT`, `SIGTERM`, and `unhandledRejection`.
  - Linking uses 6-char uppercase hex codes (`3` random bytes, 5-minute TTL) stored on `User`, bound to numeric `telegramChatId` (`String(msg.chat.id)`), invalidated immediately on link/expiry.
  - Deduplication: `isDuplicateMessage(chatId, messageId)` keeps `${chatId}:${messageId}` in an in-memory `Map` (prunes >10-minute entries once size exceeds `2000`; resets on process restart).
  - Parser requires a positive numeric amount and classifies investment keywords (`sip`, `fd`, `rd`, `ppf`, `nps`, `stocks`, `etf`, `gold`, `invest*`) as `type: 'expense'`, `category: 'Investments'`, `budgetCategory: 'Savings/Investment'`.

## 5. Security & Middleware Pipeline (`server/server.js`)

1. `helmet()` security headers.
2. `cors()` — allows requests with no `Origin` or non-production `NODE_ENV`. In production, trims trailing slashes and allows `localhost` (`5173`, `3000`), `https://bytebudget-tracker.netlify.app`, `CLIENT_URL` entries, and `https://<subdomain>.netlify.app`. Rejects disallowed origins cleanly (`callback(null, false)`).
3. JSON/URL-encoded body parsers (`1mb` limit).
4. `express-rate-limit`: `500` req / 15m on `/api`; `25` req / 15m on `/api/auth/login` and `/api/auth/register`.
5. Note: `express-mongo-sanitize`, `xss-clean`, `pino-http`, and `winston` appear in `server/package.json` dependencies (and `@tanstack/react-query` in `client/package.json`) but are **not** mounted or imported in runtime code.
