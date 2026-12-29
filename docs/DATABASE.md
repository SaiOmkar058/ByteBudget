# ByteBudget Database Reference

Database ODM: Mongoose `8.19.2` over MongoDB ([server/config/db.js](../server/config/db.js)).

## 1. Environment Isolation & Connection Policy

- **Local Development:** `server/.env` sets `MONGO_URI` to local MongoDB (`mongodb://127.0.0.1:27017/bytebudget`). Local MongoDB data files reside in `server_db/` (ignored by Git).
- **Production:** Render backend connects to MongoDB Atlas via hosted `MONGO_URI` (exact hosted cluster URL/credentials live outside the repository and are not verifiable from local files).
- **Startup & Retry ([db.js](../server/config/db.js)):** Requires `process.env.MONGO_URI`; retries up to 5 times (`Math.min(3000 * (i + 1), 15000)` ms delay) and terminates (`process.exit(1)`) if connection fails completely.

## 2. Collections & Schemas

### `users` ([User.js](../server/models/User.js))
| Field | Type / Constraints | Default |
| :--- | :--- | :--- |
| `name` | `String`, required | — |
| `email` | `String`, required, unique, lowercase | — |
| `password` | `String`, required, `minlength: 6` | — |
| `preferences.monthlyBudget` | `Number`, `min: 0` | `35000` |
| `preferences.savingsGoal` | `Number`, `min: 0` | `10000` |
| `preferences.currency` | `String`, enum `['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'AED']` | `'INR'` |
| `preferences.theme` | `String`, enum `['light', 'dark']` | `'light'` |
| `telegramChatId` | `String`, `sparse: true`, `unique: true` | `undefined` |
| `telegramLinkingCode` | `{ code: String (indexed), expiresAt: Date }` | `{ code: null, expiresAt: null }` |
- `timestamps: true` (`createdAt`, `updatedAt`).
- `pre('save')`: hashes `password` with `bcryptjs` (`salt = 10`) only when `isModified('password')`. `matchPassword` uses `bcrypt.compare`. Password hashes are portable across local and Atlas DBs.

### `transactions` ([Transaction.js](../server/models/Transaction.js))
| Field | Type / Constraints | Default |
| :--- | :--- | :--- |
| `user` | `ObjectId` ref `'User'`, required | — |
| `type` | `String`, enum `['income', 'expense']`, required | — |
| `category` | `String`, required, trimmed | — |
| `subcategory` | `String`, trimmed | `''` |
| `amount` | `Number`, required, `min: 0` | — |
| `description` | `String`, trimmed | `''` |
| `budgetCategory` | `String`, enum `['Need', 'Want', 'Savings/Investment', '']` | `''` |
| `date` | `Date`, required | `Date.now` |
- `timestamps: true`.
- **Indexes:** `{ user: 1, date: -1 }`, `{ user: 1, type: 1 }`, `{ user: 1, category: 1 }`.

### `debts` ([Debt.js](../server/models/Debt.js))
| Field | Type / Constraints | Default |
| :--- | :--- | :--- |
| `user` | `ObjectId` ref `'User'`, required | — |
| `name`, `type` | `String`, required, trimmed | — |
| `principalAmount`, `interestRate`, `emiAmount` | `Number`, required, `min: 0` | — |
| `totalEMIs` | `Number`, required, `min: 1` | — |
| `emisPaid` | `Number`, `min: 0` | `0` |
| `automateEMI` | `Boolean` | `false` |
| `startDate` | `Date` | `Date.now` |
- `timestamps: true`. **Indexes:** `{ user: 1, createdAt: -1 }`, `{ user: 1, automateEMI: 1 }`.

### `subscriptions` ([Subscription.js](../server/models/Subscription.js))
| Field | Type / Constraints | Default |
| :--- | :--- | :--- |
| `user` | `ObjectId` ref `'User'`, required | — |
| `name` | `String`, required, trimmed | — |
| `amount` | `Number`, required, `min: 0` | — |
| `billingCycle` | `String`, enum `['monthly', 'yearly']` | `'monthly'` |
| `category` | `String`, trimmed | `'Entertainment'` |
| `nextDueDate` | `Date`, required | — |
| `isActive` | `Boolean` | `true` |
- `timestamps: true`. **Indexes:** `{ user: 1, nextDueDate: 1 }`, `{ user: 1, isActive: 1 }`.

## 3. Data Compatibility & `server/migrate.js` Warning

- **Backward-Compatible Categories:** Historical transactions containing `'Food'`, `'Bills'`, `'Investment'`, `'Others'`, or empty `subcategory` / `budgetCategory` are supported without rewriting DB records. UI maps legacy strings via [categories.js](../client/src/utils/categories.js), and `automateEMIDeductions` still writes `category: 'Bills'`.
- **WARNING — [server/migrate.js](../server/migrate.js) Is Destructive on Destination:**
  - Reads `ATLAS_URI` (throws if missing) and destination `LOCAL_URI` (`process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/bytebudget'`).
  - Copies **`users` and `transactions` collections ONLY** (does **not** copy `debts` or `subscriptions`).
  - Executes `deleteMany({})` on the destination `users` and `transactions` collections before `insertMany`. Never run without explicit user approval, always verify source/destination DB names, confirm destination data needs no preservation, and never use production as the migration destination (see [AGENTS.md](../AGENTS.md)).
