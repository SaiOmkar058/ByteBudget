/**
 * Shared backend category taxonomy, legacy aliases, and classification helpers.
 * Mirrors client/src/utils/categories.js so server-side reports and Telegram
 * insights classify transactions consistently with the web UI.
 */

const EXPENSE_CATEGORIES = [
  { name: 'Food & Dining', defaultBudgetCategory: 'Need', subcategories: ['Restaurants', 'Food Delivery', 'Snacks'] },
  { name: 'Groceries', defaultBudgetCategory: 'Need', subcategories: [] },
  { name: 'Transport', defaultBudgetCategory: 'Need', subcategories: ['Fuel', 'Public Transport', 'Cab', 'Vehicle Maintenance'] },
  { name: 'Housing & Rent', defaultBudgetCategory: 'Need', subcategories: ['Rent', 'Maintenance', 'Hostel'] },
  { name: 'Bills & Utilities', defaultBudgetCategory: 'Need', subcategories: ['Electricity', 'Water', 'Internet', 'Mobile Recharge'] },
  { name: 'Shopping', defaultBudgetCategory: 'Want', subcategories: ['Clothing', 'Footwear', 'Electronics', 'Accessories'] },
  { name: 'Entertainment', defaultBudgetCategory: 'Want', subcategories: [] },
  { name: 'Healthcare', defaultBudgetCategory: 'Need', subcategories: ['Medicines', 'Doctor Consultation', 'Medical Tests'] },
  { name: 'Education', defaultBudgetCategory: 'Need', subcategories: [] },
  { name: 'Personal Care', defaultBudgetCategory: 'Want', subcategories: [] },
  { name: 'Travel', defaultBudgetCategory: 'Want', subcategories: [] },
  { name: 'Subscriptions', defaultBudgetCategory: 'Want', subcategories: ['Streaming', 'Music', 'Software'] },
  { name: 'Family & Personal', defaultBudgetCategory: 'Need', subcategories: [] },
  { name: 'Insurance', defaultBudgetCategory: 'Need', subcategories: [] },
  { name: 'Loan & EMI', defaultBudgetCategory: 'Need', subcategories: [] },
  { name: 'Taxes & Fees', defaultBudgetCategory: 'Need', subcategories: [] },
  {
    name: 'Investments',
    defaultBudgetCategory: 'Savings/Investment',
    subcategories: [
      'Mutual Fund SIP',
      'Stocks',
      'ETFs',
      'Fixed Deposit (FD)',
      'Recurring Deposit (RD)',
      'PPF',
      'NPS',
      'Gold',
      'Other Investments',
    ],
  },
  { name: 'Other', defaultBudgetCategory: 'Want', subcategories: [] },
];

const INCOME_CATEGORIES = [
  { name: 'Salary', type: 'earned' },
  { name: 'Freelance', type: 'earned' },
  { name: 'Business', type: 'earned' },
  { name: 'Investment Returns', type: 'investment' },
  { name: 'Interest Income', type: 'investment' },
  { name: 'Dividends', type: 'investment' },
  { name: 'Rental Income', type: 'passive' },
  { name: 'Bonus', type: 'earned' },
  { name: 'Pocket Money / Allowance', type: 'other' },
  { name: 'Gift', type: 'other' },
  { name: 'Refund / Cashback', type: 'inflow_adjustment' },
  { name: 'Reimbursement', type: 'inflow_adjustment' },
  { name: 'Other', type: 'other' },
];

const CATEGORY_ALIASES = {
  Food: 'Food & Dining',
  Bills: 'Bills & Utilities',
  Investment: 'Investments',
  Others: 'Other',
};

const INVESTMENT_SUBCATEGORIES = new Set(
  EXPENSE_CATEGORIES.find((c) => c.name === 'Investments').subcategories.map((s) => s.toLowerCase())
);

const EXPENSE_BUDGET_MAP = new Map(
  EXPENSE_CATEGORIES.map((c) => [c.name.toLowerCase(), c.defaultBudgetCategory])
);

const INCOME_TYPE_MAP = new Map(
  INCOME_CATEGORIES.map((c) => [c.name.toLowerCase(), c.type])
);

function normalizeCategory(category, type = 'expense') {
  const trimmed = typeof category === 'string' ? category.trim() : '';
  if (!trimmed) return type === 'income' ? 'Salary' : 'Other';
  if (CATEGORY_ALIASES[trimmed]) {
    if (trimmed === 'Investment' && type === 'income') {
      return 'Investment Returns';
    }
    return CATEGORY_ALIASES[trimmed];
  }
  return trimmed;
}

function getDefaultBudgetCategory(category) {
  const norm = normalizeCategory(category, 'expense');
  if (norm === 'Investments') return 'Savings/Investment';
  return EXPENSE_BUDGET_MAP.get(norm.toLowerCase()) || 'Want';
}

function isInvestmentCategory(category, subcategory = '') {
  const norm = normalizeCategory(category, 'expense');
  if (norm === 'Investments') return true;
  if (typeof subcategory === 'string' && subcategory.trim()) {
    return INVESTMENT_SUBCATEGORIES.has(subcategory.trim().toLowerCase());
  }
  return false;
}

function isInvestmentTransaction(txn) {
  if (!txn || txn.type !== 'expense') return false;
  return (
    isInvestmentCategory(txn.category, txn.subcategory) ||
    txn.budgetCategory === 'Savings/Investment'
  );
}

function getIncomeType(category) {
  const norm = normalizeCategory(category, 'income');
  return INCOME_TYPE_MAP.get(norm.toLowerCase()) || 'other';
}

function classifyIncomeBucket(category) {
  const type = getIncomeType(category);
  if (type === 'earned') return 'earned';
  if (type === 'investment' || type === 'passive') return 'investmentPassive';
  if (type === 'inflow_adjustment') return 'refunds';
  return 'other';
}

module.exports = {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  CATEGORY_ALIASES,
  normalizeCategory,
  getDefaultBudgetCategory,
  isInvestmentCategory,
  isInvestmentTransaction,
  getIncomeType,
  classifyIncomeBucket,
};
