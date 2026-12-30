# ByteBudget API & Telegram Contract

Base URL: `VITE_API_URL` (client default: `http://localhost:5000/api`). Protected routes require header `Authorization: Bearer <token>` verified by [protect](../server/middleware/auth.js) (`401` on missing/invalid token or deleted user).

## 1. Rate Limits & Status Codes

- **Rate Limits ([server/server.js](../server/server.js)):** `500` req / 15 min on `/api/*`; `25` req / 15 min on `POST /api/auth/login` and `POST /api/auth/register` (returns `429` Too Many Requests when exceeded).
- **Standard Statuses:** `200` OK, `201` Created, `400` Validation/Duplicate/Bad Request, `401` Unauthorized/Ownership mismatch, `404` Not Found, `429` Rate Limited, `500` Server Error, `503` Health Degraded (`readyState !== 1`).

## 2. Health & Root Endpoints

| Method | Path | Access | Response |
| :--- | :--- | :--- | :--- |
| `GET` | `/` | Public | `{ message }` |
| `GET` | `/health` | Public | `200` (`readyState === 1`) or `503`: `{ status: "ok" \| "degraded", server: "operational", database: "disconnected" \| "connected" \| "connecting" \| "disconnecting" \| "unknown", uptime, timestamp }` |

## 3. Auth & Profile (`/api/auth` — [routes/auth.js](../server/routes/auth.js))

| Method | Path | Access | Request Body / Params | Response (`200` / `201`) & Errors |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | `{ name, email, password }` | `201`: `{ _id, name, email, preferences, token }` (`400` if user exists; `500` on schema/server error) |
| `POST` | `/api/auth/login` | Public | `{ email, password }` | `200`: `{ _id, name, email, preferences, token }` (`401` invalid credentials; `500` server error) |
| `GET` | `/api/auth/me` | Protected | — | `200`: `{ _id, name, email, preferences }` (`404` if user missing; `500` server error) |
| `PUT` | `/api/auth/profile` | Protected | `{ name }` (non-empty, trimmed) | `200`: `{ _id, name, email, preferences }` (`400` empty name / validation error) |
| `PUT` | `/api/auth/preferences` | Protected | Optional `{ monthlyBudget, savingsGoal, currency, theme }` (`>= 0` numbers; enum check) | `200`: `{ _id, name, email, preferences }` (`404` missing user; `400` validation error) |
| `PUT` | `/api/auth/password` | Protected | `{ currentPassword, newPassword }` (`newPassword.length >= 6`) | `200`: `{ message: "Password updated successfully" }` (`400` missing/short; `401` wrong current password) |
| `POST` | `/api/auth/telegram/link-code` | Protected | — | `200`: `{ code, expiresAt, expiresInSeconds: 300, botUsername: "ByteBudget_ExpenseBot" }` (`404`/`500`) |
| `GET` | `/api/auth/telegram/status` | Protected | — | `200`: `{ isLinked, telegramChatId (masked "••••XXXX" \| null), botUsername }` (`404`/`500`) |
| `POST` | `/api/auth/telegram/unlink` | Protected | — | `200`: `{ message: "Telegram account unlinked successfully", isLinked: false }` (`404`/`500`) |

## 4. Transactions (`/api/transactions` — [routes/transactions.js](../server/routes/transactions.js))

All routes require `protect`. Route declaration order: `GET /`, `POST /`, `GET /stats`, `POST /automate-emi`, `PUT /:id`, `DELETE /:id`, `GET /budget-stats`. Static `POST /automate-emi` **must** stay before `/:id`; keep any future static `GET` routes before `GET /:id` (currently no `GET /:id` exists).

| Method | Path | Request / Behavior | Response & Errors |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/transactions` | Sorted by `{ date: -1 }` for `req.user._id` | `200`: Array of `Transaction` docs (`500` on error) |
| `POST` | `/api/transactions` | `{ type, category, subcategory?, amount, description?, budgetCategory?, date? }` (auto-sets `budgetCategory: "Savings/Investment"` if empty & `category` is `Investments`/`Investment` on `expense`) | `201`: Created `Transaction` (`400` on validation error) |
| `PUT` | `/api/transactions/:id` | Whitelisted fields: `type`, `category`, `subcategory`, `amount`, `description`, `budgetCategory`, `date` (`runValidators: true`, checks `transaction.user === req.user._id`) | `200`: Updated `Transaction` (`404` missing, `401` ownership mismatch, `400` validation error) |
| `DELETE` | `/api/transactions/:id` | Ownership check | `200`: `{ message: "Transaction removed" }` (`404` missing, `401` mismatch, `500` error) |
| `GET` | `/api/transactions/stats` | Uses shared `financeService.getBalanceSummary` (counts `type === 'income'` vs `type === 'expense'`) | `200`: `{ totalIncome, totalExpenses, balance, transactionCount }` (`500` error) |
| `GET` | `/api/transactions/budget-stats` | Aggregates user `expense` totals by `budgetCategory` (`''` defaults to `Want`) against `monthlyBudget` (`35000` fallback) & `savingsGoal` (`10000` fallback) | `200`: `{ monthlyBudget, spendingByCategory, budgetRemaining, percentageUsed, warnings }` (`500` error) |
| `POST` | `/api/transactions/automate-emi` | Processes debts with `automateEMI: true` and `emisPaid < totalEMIs`; creates `expense` (`category: "Bills"`, `budgetCategory: "Need"`) and increments `emisPaid` | `200`: `{ message, processed: [{ debtName, emiAmount, emisPaidNow, remainingEMIs, transactionId }], skipped: [{ name, reason }] }` (`500` error) |

## 5. Debts (`/api/debts`) & Subscriptions (`/api/subscriptions`)

All routes require `protect` and enforce ownership (`404` if missing, `401` if `doc.user.toString() !== req.user._id.toString()`).

- **Debts ([routes/debts.js](../server/routes/debts.js)):** `GET /` (`200` array sorted `createdAt: -1`, `500` error), `POST /` (`{ name, type, principalAmount, interestRate, totalEMIs, emisPaid?, emiAmount, automateEMI?, startDate? }` → `201` doc, `400` validation error), `PUT /:id` (same fields whitelisted + `runValidators: true` → `200` doc, `404`/`401`/`400`), `DELETE /:id` (`200` `{ message: "Debt removed" }`, `404`/`401`/`500`).
- **Subscriptions ([routes/subscriptions.js](../server/routes/subscriptions.js)):** `GET /` (`200` array sorted `nextDueDate: 1`, `500` error), `POST /` (`{ name, amount, billingCycle?, category?, nextDueDate, isActive? }` → `201` doc, `400` validation error), `PUT /:id` (same fields whitelisted + `runValidators: true` → `200` doc, `404`/`401`/`400`), `DELETE /:id` (`200` `{ message: "Subscription removed" }`, `404`/`401`/`500`).

## 6. Telegram Bot Interface ([telegramBot.js](../server/services/telegramBot.js))

- **Chat & Dispatch Rules:**
  - All commands accept an optional `@BotName` suffix (commands targeting a different bot are ignored).
  - All slash commands and NL transaction messages are restricted to private (`1:1`) chats (`chat.type === 'private'`).
  - Unrecognized or malformed `/commands` return a helpful reply pointing to `/help` (never logged as transactions).
  - Responses use Telegram `HTML` parse mode with dynamic value escaping, user-configured currency (`user.preferences.currency`, `INR` default), and `Asia/Kolkata` (IST) default display timezone via [dateUtils.js](../server/utils/dateUtils.js).
- **Commands:**
  - `/start` — Greets linked user with email and inline main menu keyboard, or provides Settings linking steps.
  - `/help` — Lists commands and sample Expense/Income/Investment formats.
  - `/link <CODE>` — Case-insensitive 6-char code check with per-chat invalid-attempt throttling (`5` failures / `5` min); rejects missing/invalid/expired (>5m) codes or Telegram IDs already bound to another ByteBudget user; atomically binds `telegramChatId` and clears code.
  - `/unlink` — Atomically `$unset`s `telegramChatId` and clears any pending code.
  - `/balance` — Uses shared `financeService.getBalanceSummary` (`totalIncome`, `totalExpenses`, `balance`, `transactionCount`) formatted in the user's currency.
  - `/recent` — Uses shared `financeService.getRecentTransactions` to list up to 5 latest transactions sorted by `{ date: -1, createdAt: -1, _id: -1 }`.
  - `/menu` — Opens the interactive inline navigation menu (`Balance`, `Recent`, `Reports`, `Budget`, `Top Categories`, `Help`).
  - `/today` / `/yesterday` — Daily report in `Asia/Kolkata` (IST) separating Income, Consumption Expenses, and Investments.
  - `/date DD-MM-YYYY` — Strict single-date report (rejects invalid or future dates).
  - `/report DD-MM-YYYY DD-MM-YYYY` — Inclusive custom-range report (max `366` days; rejects invalid, reversed, or future ranges).
  - `/month` / `/month MM-YYYY` — Current or specified month summary (rejects invalid or future months).
  - `/budget` — Current-month budget & savings-goal summary (independent of legacy `GET /api/transactions/budget-stats`; preserves `null` vs `0` vs positive targets).
  - `/top` — Top 5 current-month consumption categories with investments reported separately.
- **Interactive Inline Keyboards & Callbacks:**
  - Static allowlisted `callback_data` actions (`nav:*`, `rpt:*`, including `Back to Menu`) enforce private-chat and sender-ID checks, deduplicate `callback_query.id`, and edit the existing message in place (with fallback send if editing fails, and no-op on `message is not modified`).
  - Report submenu includes `Today`, `Yesterday`, `This Month`, `Previous Month`, `Top Categories`, `Custom Date`, and `Custom Range`.
  - Semantic duplicate alerts attach server-side, single-use `Save Anyway` / `Cancel` confirmation buttons (`tx:dup_confirm:<12-hex>`, `tx:dup_cancel:<12-hex>`, `2`-minute TTL, bound to `chatId` + `userId`). No user/entity IDs are carried in `callback_data`.
- **Natural Language Messages (non-`/` text from linked private `telegramChatId`):**
  - Parsed by [telegramParser.js](../server/services/telegramParser.js) with strict word-boundary category matching, Indian/Western comma & decimal amount extraction (`1,00,000`, `25,000`, `₹250.50`, `500/-`), quantity-vs-price disambiguation, and timezone-aware date extraction (`today`, `yesterday`, `DD-MM-YYYY`, `DD/MM/YYYY`, `YYYY-MM-DD`, `15 Dec`).
  - Ambiguous or underspecified messages (e.g., `Spent 500`, conflicting income/expense words, multiple ambiguous amounts) ask for clarification instead of silently saving under `Other / Want`.
  - Short-window in-memory semantic duplicate protection (`60s` per user/type/amount/date/description) prevents accidental double-sends without blocking later legitimate entries.
  - Example expenses: `Spent 150 on lunch`, `Paid 800 yesterday for electricity`, `Spent 200 on petrol`.
  - Example income: `Received 1,00,000 salary`, `Received 2,500 fd interest`, `Got 200 cashback`.
  - Example investments: `Invested 1000 in SIP`, `Invested 2000 in RD` (stored as `type: "expense"`, `category: "Investments"`, `budgetCategory: "Savings/Investment"`).
