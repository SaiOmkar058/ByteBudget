# ByteBudget

ByteBudget is a full-stack personal-finance web application and Telegram assistant built with React 19, Express 5, MongoDB, and Mongoose. All user accounts and financial records are isolated by authenticated user ID (JWT for the web app; private-chat linking for Telegram).

- **Live Frontend:** Deployed on Netlify (`https://bytebudget-tracker.netlify.app`)
- **Backend API:** Deployed on Render (Express 5 + MongoDB Atlas)
- **Technical Docs:** See [AGENTS.md](AGENTS.md) and [`docs/`](docs/)

---

## Key Features

### Web Application
- **Authentication & Account Management:** Register, sign in, session restoration via `/api/auth/me`, sign out confirmation, profile name updates, and password changes (requiring current password verification).
- **Transactions, Income & Expenses:** Create, edit, delete, search, filter, sort, and CSV import/export transactions with a 2-level category/subcategory taxonomy (preserving legacy aliases `Food`, `Bills`, `Investment`, `Others`). Expense entries classify under `Need`, `Want`, or `Savings/Investment` (`Investments` defaults automatically to `Savings/Investment`).
- **Dashboard & Budgets:** Monthly KPI cards, 50/30/20 `BudgetGauge`, spending overview chart (Chart.js themed for light/dark mode), recent activity ledger, and budget alerts.
- **Reports & Financial Insights:** 8 period filters (`This Month`, `Last Month`, `Last 3 Months`, `Last 6 Months`, `This Year`, `Last Year`, `All Time`, `Custom Range`), grouped Chart.js bar chart separating **Income**, **Consumption Expenses**, and **Investments**, income composition (`Earned`, `Investment & Passive`, `Refunds & Reimbursements`, `Other`), category breakdown toggles, consecutive calendar-month MoM comparisons, and savings/consumption insights.
- **Application-Wide DatePicker & Local Date Handling:** Custom accessible `DatePicker` (local `YYYY-MM-DD` contract, keyboard navigation, light/dark themes, mobile overlay, `min`/`max` validation) replacing native date inputs across Income, Expenses, Reports, Subscriptions, and Debt Tracker to prevent UTC midnight day-shift bugs.
- **Multi-Currency Display & Persisted Preferences:** Server-persisted user preferences (`monthlyBudget`, `savingsGoal`, `currency`, `theme`) supporting `INR`, `USD`, `EUR`, `GBP`, `CAD`, `AUD`, `JPY`, and `AED` display formatting (no FX conversion) plus synced light/dark themes.
- **Subscriptions Tracker:** Track monthly/yearly subscriptions, active/inactive status, due dates, equivalent totals, and daily background auto-renewal via `node-cron` (`0 0 * * *`, single-instance).
- **Debt & EMI Tracker:** Track loans, principal, interest rate, EMIs paid/total, and EMI amount. **Trigger EMI** (`POST /api/transactions/automate-emi`) is a manual trigger that creates an expense transaction and increments `emisPaid` for eligible debts with `automateEMI: true`.
- **Salary Calculator (FY 2026–27 / Tax Year 2026–27):** Compares estimated take-home pay under the New and Old tax regimes for resident salaried individuals (< 60 yrs) using Union Budget 2026 / Income-tax Act, 2025 references, with an option to save the selected monthly take-home salary as an income transaction.

### Telegram Assistant
A lightweight private-chat interface (`@ByteBudget_ExpenseBot` by default) that reuses ByteBudget's backend database models, categories, currency formatting, and centralized `financeService` calculations:

- **Secure Account Linking:** Single-use 6-character uppercase hex codes (5-minute TTL) generated in **Settings → Telegram Bot**, atomic consumption on `/link <CODE>`, duplicate Telegram ID protection, per-chat invalid-attempt throttling (`5` failures / `5` min), and atomic `$unset` on `/unlink`.
- **Interactive Navigation & Inline Keyboards:** `/menu` (and linked `/start`) opens an inline navigation menu (`Balance`, `Recent`, `Reports`, `Budget`, `Top Categories`, `Help`) with a Reports submenu (`Today`, `Yesterday`, `This Month`, `Previous Month`, `Top Categories`, `Custom Date`, `Custom Range`, `Back to Menu`). Messages edit in place with safe fallback if editing fails.
- **Strict Callback Security & Reliability:** Allowlisted `callback_data` (`nav:*`, `rpt:*`, and single-use 12-hex `tx:dup_confirm` / `tx:dup_cancel` tokens; no user or DB IDs in callback payloads), fail-closed private-chat and sender-ID checks, `answerCallbackQuery` acknowledgments, callback-ID deduplication, bounded in-memory caches, and idempotent polling shutdown cleanup.
- **Timezone & Currency Awareness:** Defaults to `Asia/Kolkata` (IST) for all Telegram date boundaries and display formatting via `server/utils/dateUtils.js`, and formats all amounts using the user's configured ByteBudget currency.
- **Safe HTML Formatting:** Uses Telegram `HTML` parse mode with strict escaping of all dynamic values and per-field length truncation to keep messages well under Telegram's 4,096-character limit.
- **Commands & Parsing:** All commands accept an optional `@BotName` suffix (commands targeting another bot are ignored). Unrecognized or malformed slash commands reply politely without logging transactions.

---

## Telegram Commands

All commands work in **private (1:1) chats** with the bot.

### Account & Navigation
| Command | Description |
| :--- | :--- |
| `/start` | Welcome message, link status, and inline main menu for linked users |
| `/link <CODE>` | Link your ByteBudget account using a 5-minute single-use code from Settings |
| `/unlink` | Disconnect your Telegram account and clear pending linking codes |
| `/menu` | Open the interactive inline navigation menu |
| `/balance` | All-time income, expenses, and net balance (user-configured currency) |
| `/recent` | 5 most recent transactions (sorted deterministically, IST dates) |
| `/help` | Command overview and sample transaction formats |

### Financial Reports & Insights
| Command | Description |
| :--- | :--- |
| `/today` | Today's summary (IST), separating Income, Consumption Expenses, and Investments |
| `/yesterday` | Yesterday's summary (IST) |
| `/date DD-MM-YYYY` | Summary for a specific date (strict validation; rejects invalid and future dates) |
| `/report DD-MM-YYYY DD-MM-YYYY` | Inclusive custom-range summary (up to `366` days; rejects invalid, reversed, or future ranges) |
| `/month` | Current month summary (IST) |
| `/month MM-YYYY` | Specific month summary (leap-year aware; rejects invalid and future months) |
| `/budget` | Current-month budget and savings-goal progress (independent of legacy `GET /api/transactions/budget-stats`) |
| `/top` | Top 5 current-month consumption categories with investments displayed separately |

### Natural-Language Transaction Examples
Plain text messages in a linked private chat are parsed by `server/services/telegramParser.js` (no external LLM APIs):

- **Expenses:**
  - `Spent 150 on lunch`
  - `Paid 800 yesterday for electricity`
  - `Spent 200 on petrol`
  - `Paid 5000 credit card bill`
  - `2 coffees for 150`
- **Income:**
  - `Received 1,00,000 salary`
  - `Received 25,000 freelance`
  - `Received 2,500 fd interest`
  - `Got 200 cashback`
- **Investments** *(recorded as `type: "expense"`, `category: "Investments"`, `budgetCategory: "Savings/Investment"`)*:
  - `Invested 1000 in SIP`
  - `Invested 2000 in RD`
  - `Invested 5000 in stocks`
- **Supported Dates:** `today`, `yesterday`, `DD-MM-YYYY`, `DD/MM/YYYY`, `YYYY-MM-DD`, `15 Dec`, `Dec 15, 2026`. Invalid dates, `tomorrow`, and future dates are rejected.
- **Ambiguity & Duplicate Safeguards:**
  - Word-boundary keyword matching prevents false positives (e.g., `card` is not matched as `RD`; `movie` is not matched as `VI`).
  - Supports Indian/Western comma formats (`1,00,000`, `25,000`), decimals (up to 2 places), currency markers (`₹`, `$`, `rs.`, `inr`, `usd`, `/-`), and rejects negative amounts.
  - Underspecified messages (e.g., `Spent 500`), conflicting income/expense keywords, multiple ambiguous amounts, and investment liquidations (`Sold stocks 10000`, `Withdrew 5000 from FD`) prompt for clarification instead of silently saving under `Other / Want`.
  - A `60`-second in-memory semantic duplicate guard (with in-flight race lock) catches accidental double-sends and attaches single-use **Save Anyway / Cancel** confirmation buttons.

---

## Technology Stack & Architecture

| Layer | Technology | Hosting |
| :--- | :--- | :--- |
| **Frontend (`client/`)** | React 19, Vite, React Router DOM 6, Axios, Chart.js (`react-chartjs-2`), Recharts, `date-fns`, `framer-motion`, `react-icons`, `react-toastify`, `papaparse`, `jspdf`, `html2canvas`, plain CSS design tokens | Netlify (`https://bytebudget-tracker.netlify.app` + `_redirects` SPA routing) |
| **Backend (`server/`)** | Node.js, Express 5, Mongoose 8, JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`, `express-rate-limit`, `node-cron`, `node-telegram-bot-api` | Render Web Service |
| **Database** | MongoDB (Local `127.0.0.1` for dev; MongoDB Atlas for production — strictly separated) | Local / MongoDB Atlas |

---

## Local Setup

### Prerequisites
- Node.js (with built-in `node:test`; verified on `v26.3.0`)
- npm
- A running local MongoDB instance

### 1. Install Dependencies
```bash
npm --prefix server install
npm --prefix client install
```

### 2. Configure Environment Variables

Create `server/.env` (never commit `.env` files):

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `MONGO_URI` | **Yes** | MongoDB connection string (e.g., local `mongodb://127.0.0.1:27017/bytebudget`; use Atlas only via Render env in production). |
| `JWT_SECRET` | **Yes** | Long random secret for signing/verifying 30-day JWTs. |
| `PORT` | No | Express port (`5000` default). |
| `NODE_ENV` | Recommended | `development` locally; `production` on Render (enables strict CORS allowlist and auto-enables bot polling unless disabled). |
| `CLIENT_URL` | Prod recommended | Comma-separated allowed frontend origins for production CORS. |
| `TELEGRAM_BOT_TOKEN` | Optional | BotFather token. Keep server-only; **never run two pollers with the same token simultaneously**. |
| `ENABLE_TELEGRAM_BOT` | Optional | Polling guard flag. Outside production (`NODE_ENV !== 'production'`), polling stays **off** unless explicitly set to `true` (use a dedicated dev bot token locally). In production, polling starts automatically unless set to `false`. |

Optional `client/.env`:

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `VITE_API_URL` | Recommended | Backend API base URL (defaults to `http://localhost:5000/api` locally; set to your Render `/api` URL on Netlify). |

### 3. Run Locally
```bash
# Terminal 1 — Backend API
npm --prefix server run dev

# Terminal 2 — Frontend SPA
npm --prefix client run dev
```

Verify the backend health endpoint at `http://localhost:5000/health` (returns HTTP `200` with `"status": "ok"` and `"database": "connected"`, plus `server`, `uptime`, and `timestamp`; returns `503` when MongoDB is disconnected). Open the Vite URL (normally `http://localhost:5173`).

---

## API Overview

Protected endpoints require `Authorization: Bearer <token>`. Full request/response contracts live in [docs/API.md](docs/API.md).

| Area | Endpoints |
| :--- | :--- |
| **Health** | `GET /`, `GET /health` |
| **Auth & Preferences** | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`, `PUT /api/auth/profile`, `PUT /api/auth/preferences`, `PUT /api/auth/password` |
| **Telegram Linking** | `POST /api/auth/telegram/link-code`, `GET /api/auth/telegram/status`, `POST /api/auth/telegram/unlink` |
| **Transactions** | `GET /api/transactions`, `POST /api/transactions`, `GET /api/transactions/stats`, `POST /api/transactions/automate-emi`, `PUT /api/transactions/:id`, `DELETE /api/transactions/:id`, `GET /api/transactions/budget-stats` |
| **Subscriptions** | `GET /api/subscriptions`, `POST /api/subscriptions`, `PUT /api/subscriptions/:id`, `DELETE /api/subscriptions/:id` |
| **Debts** | `GET /api/debts`, `POST /api/debts`, `PUT /api/debts/:id`, `DELETE /api/debts/:id` |

---

## Project Layout

```text
ByteBudget/
├── AGENTS.md                   # Hard invariants, verification commands, doc map
├── docs/                       # ARCHITECTURE.md, API.md, DATABASE.md, DEVELOPMENT.md, ROADMAP.md
├── client/                     # React 19 + Vite SPA
│   ├── public/                 # Netlify _redirects SPA rule
│   └── src/
│       ├── components/         # Layout, Common (DatePicker, CustomSelect, ConfirmModal...), charts, modals
│       ├── contexts/           # AuthContext
│       ├── hooks/
│       ├── pages/              # Landing, Login, Register, Dashboard, Transactions, Income, Expenses, Reports, Settings, Subscriptions, DebtTracker, SalaryCalculator
│       ├── services/           # Axios API client
│       ├── styles/             # Design tokens & global theme CSS
│       └── utils/              # categories, currency, date, reports, csv, recurring, taxConfig
└── server/                     # Express 5 + Mongoose API
    ├── config/                 # MongoDB connection with retry
    ├── controllers/            # REST route handlers
    ├── cron/                   # Daily subscription scheduler (node-cron)
    ├── middleware/             # JWT auth middleware
    ├── models/                 # User, Transaction, Debt, Subscription
    ├── routes/                 # Express routers
    ├── services/               # telegramBot, telegramParser, financeService
    ├── tests/                  # Node built-in unit/regression tests (T1–T5)
    └── utils/                  # categories, currency, dateUtils, telegramFormat
```

---

## Testing & Verification

Backend Telegram Assistant unit and regression tests use Node's built-in `node:test` runner (no extra dependencies, no live DB or Telegram polling required):

```bash
# Run full Telegram Assistant T1–T5 test suite (49 tests)
node --test server/tests/telegramT1.test.js server/tests/telegramT2.test.js server/tests/telegramT3.test.js server/tests/telegramT4.test.js server/tests/telegramT5.test.js

# Backend syntax checks
node --check server/server.js

# Frontend production build & lint
npm --prefix client run build
npm --prefix client run lint
```

*Note:* There is currently no automated frontend test suite or `test` script in `package.json`. Always keep static/unit checks distinct from live runtime verification.

---

## Known Limitations

- **Telegram live polling:** Local development keeps polling disabled by default (`ENABLE_TELEGRAM_BOT`) to avoid HTTP `409` conflicts with the production Render instance. Live end-to-end Telegram testing requires a single active poller (or a dedicated dev bot token).
- **In-memory bot state:** Message/callback deduplication, semantic duplicate fingerprints, pending duplicate confirmations, and `/link` attempt throttles reset on process restart or redeploy.
- **Nullable budget/savings backend follow-up:** The `User` schema currently still defaults `monthlyBudget`/`savingsGoal` to `35000`/`10000` (optional `null` vs `0` backend semantics and legacy `GET /api/transactions/budget-stats` updates are tracked as a separate future task in [docs/ROADMAP.md](docs/ROADMAP.md)).
- **EMI simulation & single-instance cron:** `POST /api/transactions/automate-emi` is manually triggered (not scheduled), and the `node-cron` subscription scheduler assumes a single backend instance (no distributed lock).
- **CSV import/export enhancements:** RFC 4180 quoting polish, preview modal, duplicate detection, and formula-injection sanitization are planned for **Phase 3**.
- **Pre-existing client lint item:** `client/src/utils/categories.js:315` has 1 pre-existing `no-unused-vars` ESLint error (`subcategory`).
