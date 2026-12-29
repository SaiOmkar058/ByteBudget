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
| `GET` | `/api/transactions/stats` | Aggregates all user transactions (`type === 'income'` vs `else` expenses) | `200`: `{ totalIncome, totalExpenses, balance, transactionCount }` (`500` error) |
| `GET` | `/api/transactions/budget-stats` | Aggregates user `expense` totals by `budgetCategory` (`''` defaults to `Want`) against `monthlyBudget` (`35000` fallback) & `savingsGoal` (`10000` fallback) | `200`: `{ monthlyBudget, spendingByCategory, budgetRemaining, percentageUsed, warnings }` (`500` error) |
| `POST` | `/api/transactions/automate-emi` | Processes debts with `automateEMI: true` and `emisPaid < totalEMIs`; creates `expense` (`category: "Bills"`, `budgetCategory: "Need"`) and increments `emisPaid` | `200`: `{ message, processed: [{ debtName, emiAmount, emisPaidNow, remainingEMIs, transactionId }], skipped: [{ name, reason }] }` (`500` error) |

## 5. Debts (`/api/debts`) & Subscriptions (`/api/subscriptions`)

All routes require `protect` and enforce ownership (`404` if missing, `401` if `doc.user.toString() !== req.user._id.toString()`).

- **Debts ([routes/debts.js](../server/routes/debts.js)):** `GET /` (`200` array sorted `createdAt: -1`, `500` error), `POST /` (`{ name, type, principalAmount, interestRate, totalEMIs, emisPaid?, emiAmount, automateEMI?, startDate? }` → `201` doc, `400` validation error), `PUT /:id` (same fields whitelisted + `runValidators: true` → `200` doc, `404`/`401`/`400`), `DELETE /:id` (`200` `{ message: "Debt removed" }`, `404`/`401`/`500`).
- **Subscriptions ([routes/subscriptions.js](../server/routes/subscriptions.js)):** `GET /` (`200` array sorted `nextDueDate: 1`, `500` error), `POST /` (`{ name, amount, billingCycle?, category?, nextDueDate, isActive? }` → `201` doc, `400` validation error), `PUT /:id` (same fields whitelisted + `runValidators: true` → `200` doc, `404`/`401`/`400`), `DELETE /:id` (`200` `{ message: "Subscription removed" }`, `404`/`401`/`500`).

## 6. Telegram Bot Interface ([telegramBot.js](../server/services/telegramBot.js))

- **Commands:**
  - `/start` — Greets linked user with email or provides Settings linking steps.
  - `/help` — Lists commands and sample Expense/Income/Investment formats.
  - `/link <CODE>` — Case-insensitive 6-char code check; rejects missing/invalid/expired (>5m) codes or Telegram IDs already bound to another ByteBudget user; binds `telegramChatId` and clears code.
  - `/unlink` — Clears `telegramChatId` and pending code.
  - `/balance` — Sums all linked user transactions (`totalIncome`, `totalExpenses`, `netBalance`, count).
  - `/recent` — Lists up to 5 latest transactions sorted by `date: -1`.
- **Natural Language Messages (non-`/` text from linked `telegramChatId`):**
  - Parsed by [telegramParser.js](../server/services/telegramParser.js); requires numeric amount `> 0` (`₹`, `rs`, `inr`, commas supported).
  - Example expenses: `Spent 150 on lunch`, `Paid 800 for electricity`, `Spent 200 on petrol`.
  - Example income: `Received 26000 salary`, `Received 500 from freelance work`, `Got 200 cashback`.
  - Example investments: `Invested 1000 in SIP`, `Invested 2000 in RD` (stored as `type: "expense"`, `category: "Investments"`, `budgetCategory: "Savings/Investment"`).
