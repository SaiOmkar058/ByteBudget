/**
 * Shared financial aggregation service for ByteBudget backend.
 *
 * Reused by REST controllers and the Telegram bot so financial calculation
 * logic lives in one place.
 */

const Transaction = require('../models/Transaction');
const {
  normalizeCategory,
  getDefaultBudgetCategory,
  isInvestmentTransaction,
  classifyIncomeBucket,
} = require('../utils/categories');

/**
 * Pure calculation for all-time balance summary from a list of transactions.
 */
function calculateBalanceSummary(transactions = []) {
  let totalIncome = 0;
  let totalExpenses = 0;
  const list = Array.isArray(transactions) ? transactions : [];

  for (const transaction of list) {
    const amount = Number(transaction?.amount) || 0;
    if (transaction?.type === 'income') {
      totalIncome += amount;
    } else if (transaction?.type === 'expense') {
      totalExpenses += amount;
    }
  }

  return {
    totalIncome,
    totalExpenses,
    balance: totalIncome - totalExpenses,
    transactionCount: list.length,
  };
}

/**
 * Fetches and computes the all-time balance summary for a specific user.
 */
async function getBalanceSummary(userId) {
  const transactions = await Transaction.find({ user: userId })
    .select('type amount')
    .lean();

  return calculateBalanceSummary(transactions);
}

/**
 * Fetches a user's most recent transactions with deterministic tiebreaking.
 */
async function getRecentTransactions(userId, limit = 5) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 50) : 5;
  return await Transaction.find({ user: userId })
    .sort({ date: -1, createdAt: -1, _id: -1 })
    .limit(safeLimit)
    .lean();
}

function buildSortedCategoryArray(totalsMap, totalAmount) {
  return Array.from(totalsMap.entries())
    .map(([category, meta]) => ({
      category,
      amount: meta.amount,
      count: meta.count,
      isInvestment: Boolean(meta.isInvestment),
      percentage: totalAmount > 0 ? (meta.amount / totalAmount) * 100 : 0,
    }))
    .sort((a, b) => {
      if (b.amount !== a.amount) return b.amount - a.amount;
      return a.category.localeCompare(b.category);
    });
}

function parseOptionalPreferenceTarget(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return num;
}

/**
 * Pure period summary separating Income, Consumption Expenses, and Investments.
 * Matches the financial definitions in client/src/utils/reports.js.
 */
function calculatePeriodSummary(transactions = []) {
  const list = Array.isArray(transactions) ? transactions : [];
  let totalIncome = 0;
  let consumptionExpenses = 0;
  let investments = 0;
  let validCount = 0;

  const incomeBreakdown = {
    earned: 0,
    investmentPassive: 0,
    refunds: 0,
    other: 0,
  };

  const consumptionMap = new Map();
  const investmentMap = new Map();
  const allOutflowsMap = new Map();

  for (const tx of list) {
    if (!tx) continue;
    const rawAmount = Number(tx.amount);
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0;

    if (tx.type === 'income') {
      validCount += 1;
      totalIncome += amount;
      const bucket = classifyIncomeBucket(tx.category);
      incomeBreakdown[bucket] += amount;
    } else if (tx.type === 'expense') {
      validCount += 1;
      const isInv = isInvestmentTransaction(tx);
      const normCat = normalizeCategory(tx.category, 'expense');

      const existingAll = allOutflowsMap.get(normCat) || { amount: 0, count: 0, isInvestment: isInv };
      existingAll.amount += amount;
      existingAll.count += 1;
      if (isInv) existingAll.isInvestment = true;
      allOutflowsMap.set(normCat, existingAll);

      if (isInv) {
        investments += amount;
        const invLabel =
          typeof tx.subcategory === 'string' && tx.subcategory.trim()
            ? tx.subcategory.trim()
            : normCat;
        const existingInv = investmentMap.get(invLabel) || { amount: 0, count: 0, isInvestment: true };
        existingInv.amount += amount;
        existingInv.count += 1;
        investmentMap.set(invLabel, existingInv);
      } else {
        consumptionExpenses += amount;
        const existingCons = consumptionMap.get(normCat) || { amount: 0, count: 0, isInvestment: false };
        existingCons.amount += amount;
        existingCons.count += 1;
        consumptionMap.set(normCat, existingCons);
      }
    }
  }

  const totalOutflows = consumptionExpenses + investments;
  const netBalance = totalIncome - totalOutflows;
  const savingsAndInvestmentAmount = totalIncome - consumptionExpenses;

  return {
    totalIncome,
    consumptionExpenses,
    investments,
    totalOutflows,
    netBalance,
    savingsAndInvestmentAmount,
    savingsRate: totalIncome > 0 ? (savingsAndInvestmentAmount / totalIncome) * 100 : null,
    consumptionRate: totalIncome > 0 ? (consumptionExpenses / totalIncome) * 100 : null,
    investmentRate: totalIncome > 0 ? (investments / totalIncome) * 100 : null,
    incomeBreakdown,
    transactionCount: validCount,
    categories: {
      consumption: buildSortedCategoryArray(consumptionMap, consumptionExpenses),
      investments: buildSortedCategoryArray(investmentMap, investments),
      all: buildSortedCategoryArray(allOutflowsMap, totalOutflows),
    },
  };
}

/**
 * Fetches and summarizes a user's transactions strictly within [startUtc, endUtc].
 */
async function getPeriodSummary(userId, startUtc, endUtc) {
  const transactions = await Transaction.find({
    user: userId,
    date: { $gte: startUtc, $lte: endUtc },
  })
    .select('type category subcategory amount budgetCategory date')
    .lean();

  return calculatePeriodSummary(transactions);
}

/**
 * Pure monthly budget calculation independent of legacy /api/transactions/budget-stats.
 * Preserves explicit 0 vs null targets and reports accurate savings-goal progress.
 */
function calculateMonthlyBudgetSummary(transactions = [], preferences = {}) {
  const list = Array.isArray(transactions) ? transactions : [];
  let totalIncome = 0;
  let needSpent = 0;
  let wantSpent = 0;
  let savingsAndInvestment = 0;
  let transactionCount = 0;

  for (const tx of list) {
    if (!tx) continue;
    const rawAmount = Number(tx.amount);
    const amount = Number.isFinite(rawAmount) ? rawAmount : 0;

    if (tx.type === 'income') {
      totalIncome += amount;
      transactionCount += 1;
    } else if (tx.type === 'expense') {
      transactionCount += 1;
      if (isInvestmentTransaction(tx)) {
        savingsAndInvestment += amount;
      } else {
        const bucket =
          tx.budgetCategory === 'Need' || tx.budgetCategory === 'Want'
            ? tx.budgetCategory
            : getDefaultBudgetCategory(tx.category);
        if (bucket === 'Need') {
          needSpent += amount;
        } else {
          wantSpent += amount;
        }
      }
    }
  }

  const consumptionTotal = needSpent + wantSpent;
  const totalOutflows = consumptionTotal + savingsAndInvestment;
  const monthlyBudget = parseOptionalPreferenceTarget(preferences?.monthlyBudget);
  const savingsGoal = parseOptionalPreferenceTarget(preferences?.savingsGoal);

  const budgetRemaining = monthlyBudget !== null ? monthlyBudget - consumptionTotal : null;
  const budgetUsedPercent =
    monthlyBudget !== null && monthlyBudget > 0
      ? (consumptionTotal / monthlyBudget) * 100
      : null;

  const savingsGoalRemaining =
    savingsGoal !== null ? Math.max(0, savingsGoal - savingsAndInvestment) : null;
  const savingsGoalProgressPercent =
    savingsGoal !== null && savingsGoal > 0
      ? (savingsAndInvestment / savingsGoal) * 100
      : null;

  let budgetStatus = 'not_set';
  if (monthlyBudget === 0) {
    budgetStatus = consumptionTotal > 0 ? 'exceeded' : 'zero_target';
  } else if (monthlyBudget !== null && monthlyBudget > 0) {
    if (consumptionTotal > monthlyBudget) {
      budgetStatus = 'exceeded';
    } else if (budgetUsedPercent >= 80) {
      budgetStatus = 'warning';
    } else {
      budgetStatus = 'on_track';
    }
  }

  let savingsStatus = 'not_set';
  if (savingsGoal === 0) {
    savingsStatus = 'zero_target';
  } else if (savingsGoal !== null && savingsGoal > 0) {
    if (savingsAndInvestment >= savingsGoal) {
      savingsStatus = 'achieved';
    } else if (savingsGoalProgressPercent >= 80) {
      savingsStatus = 'close';
    } else {
      savingsStatus = 'in_progress';
    }
  }

  return {
    totalIncome,
    spending: {
      Need: needSpent,
      Want: wantSpent,
      'Savings/Investment': savingsAndInvestment,
    },
    consumptionTotal,
    savingsAndInvestment,
    totalOutflows,
    netBalance: totalIncome - totalOutflows,
    monthlyBudget,
    savingsGoal,
    budgetRemaining,
    budgetUsedPercent,
    budgetStatus,
    savingsGoalRemaining,
    savingsGoalProgressPercent,
    savingsStatus,
    transactionCount,
  };
}

/**
 * Fetches and computes current-month budget progress for a specific user.
 */
async function getMonthlyBudgetSummary(userId, preferences, startUtc, endUtc) {
  const transactions = await Transaction.find({
    user: userId,
    date: { $gte: startUtc, $lte: endUtc },
  })
    .select('type category subcategory amount budgetCategory date')
    .lean();

  return calculateMonthlyBudgetSummary(transactions, preferences);
}

/**
 * Computes top consumption categories while reporting investments separately.
 * Reuses calculatePeriodSummary so aggregation logic is never duplicated.
 */
function calculateTopCategories(transactions = [], limit = 5) {
  const safeLimit = Number.isInteger(limit) && limit > 0 ? Math.min(limit, 20) : 5;
  const summary = calculatePeriodSummary(transactions);

  return {
    topConsumption: summary.categories.consumption.slice(0, safeLimit),
    totalConsumptionCategories: summary.categories.consumption.length,
    consumptionExpenses: summary.consumptionExpenses,
    topInvestments: summary.categories.investments.slice(0, 3),
    investments: summary.investments,
    totalOutflows: summary.totalOutflows,
    totalIncome: summary.totalIncome,
    transactionCount: summary.transactionCount,
  };
}

/**
 * Fetches and aggregates top categories for a user strictly within [startUtc, endUtc].
 */
async function getTopCategories(userId, startUtc, endUtc, limit = 5) {
  const transactions = await Transaction.find({
    user: userId,
    date: { $gte: startUtc, $lte: endUtc },
  })
    .select('type category subcategory amount budgetCategory date')
    .lean();

  return calculateTopCategories(transactions, limit);
}

module.exports = {
  calculateBalanceSummary,
  getBalanceSummary,
  getRecentTransactions,
  calculatePeriodSummary,
  getPeriodSummary,
  calculateMonthlyBudgetSummary,
  getMonthlyBudgetSummary,
  calculateTopCategories,
  getTopCategories,
};
