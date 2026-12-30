const test = require('node:test');
const assert = require('node:assert/strict');

const {
  MAX_REPORT_RANGE_DAYS,
  parseDayMonthYear,
  parseMonthYear,
  getUtcRangeForZonedDates,
  resolveTodayRange,
  resolveYesterdayRange,
  resolveSingleDateRange,
  resolveCustomDateRange,
  resolveMonthRange,
} = require('../utils/dateUtils');

const {
  normalizeCategory,
  getDefaultBudgetCategory,
  isInvestmentCategory,
  isInvestmentTransaction,
  classifyIncomeBucket,
} = require('../utils/categories');

const {
  calculatePeriodSummary,
  calculateMonthlyBudgetSummary,
  calculateTopCategories,
} = require('../services/financeService');

const {
  formatPercent,
  formatSignedAmount,
  buildPeriodReportMessage,
  buildBudgetMessage,
  buildTopCategoriesMessage,
} = require('../utils/telegramFormat');

const { handleIncomingMessage } = require('../services/telegramBot');
const User = require('../models/User');
const Transaction = require('../models/Transaction');

// Fixed reference timestamp: 2026-12-30T20:00:00Z = 2026-12-31 01:30:00 IST
const LATE_UTC_NOW = new Date('2026-12-30T20:00:00.000Z');
const MID_MONTH_NOW = new Date('2026-12-15T06:00:00.000Z'); // 2026-12-15 11:30 IST

// ─── Strict Date Validation & IST Boundaries ─────────────────────────────────

test('parseDayMonthYear and parseMonthYear enforce strict DD-MM-YYYY / MM-YYYY without rollover', () => {
  assert.deepEqual(parseDayMonthYear('29-02-2024'), { year: 2024, month: 2, day: 29 }); // leap year
  assert.equal(parseDayMonthYear('29-02-2025'), null); // non-leap year
  assert.equal(parseDayMonthYear('31-04-2026'), null); // April has 30 days
  assert.equal(parseDayMonthYear('1-12-2026'), null); // missing leading zero
  assert.equal(parseDayMonthYear('2026-12-15'), null); // wrong order
  assert.equal(parseDayMonthYear('15-12-1969'), null); // below MIN_REPORT_YEAR

  assert.deepEqual(parseMonthYear('12-2026'), { year: 2026, month: 12 });
  assert.equal(parseMonthYear('00-2026'), null);
  assert.equal(parseMonthYear('13-2026'), null);
  assert.equal(parseMonthYear('1-2026'), null);
  assert.equal(parseMonthYear('12-2101'), null);
});

test('IST UTC boundaries shift late-night UTC into the correct IST day', () => {
  const today = resolveTodayRange(null, LATE_UTC_NOW);
  assert.equal(today.ok, true);
  assert.deepEqual(today.startParts, { year: 2026, month: 12, day: 31 });
  assert.equal(today.startUtc.toISOString(), '2026-12-30T18:30:00.000Z');
  assert.equal(today.endUtc.toISOString(), '2026-12-31T18:29:59.999Z');

  const yesterday = resolveYesterdayRange(null, LATE_UTC_NOW);
  assert.equal(yesterday.ok, true);
  assert.deepEqual(yesterday.startParts, { year: 2026, month: 12, day: 30 });
  assert.equal(yesterday.startUtc.toISOString(), '2026-12-29T18:30:00.000Z');
  assert.equal(yesterday.endUtc.toISOString(), '2026-12-30T18:29:59.999Z');

  // Web-form UTC midnight 2026-12-30T00:00:00Z sits inside 30 Dec IST
  const webDate = new Date('2026-12-30T00:00:00.000Z').getTime();
  assert.ok(webDate >= yesterday.startUtc.getTime() && webDate <= yesterday.endUtc.getTime());
});

test('resolveSingleDateRange, resolveCustomDateRange, and resolveMonthRange guard edge cases', () => {
  // Valid single date
  const single = resolveSingleDateRange('15-12-2026', null, MID_MONTH_NOW);
  assert.equal(single.ok, true);
  assert.equal(single.dayCount, 1);

  // Future single date rejected
  const futureSingle = resolveSingleDateRange('16-12-2026', null, MID_MONTH_NOW);
  assert.equal(futureSingle.ok, false);
  assert.match(futureSingle.error, /future date/i);

  // Invalid single date rejected
  assert.equal(resolveSingleDateRange('31-02-2026', null, MID_MONTH_NOW).ok, false);

  // Reversed custom range rejected
  const reversed = resolveCustomDateRange('15-12-2026', '10-12-2026', null, MID_MONTH_NOW);
  assert.equal(reversed.ok, false);
  assert.match(reversed.error, /cannot be after/i);

  // Future custom range rejected
  const futureRange = resolveCustomDateRange('10-12-2026', '20-12-2026', null, MID_MONTH_NOW);
  assert.equal(futureRange.ok, false);
  assert.match(futureRange.error, /future/i);

  // Excessively large range (> 366 days) rejected
  const tooLarge = resolveCustomDateRange('01-01-2025', '05-01-2026', null, MID_MONTH_NOW);
  assert.equal(tooLarge.ok, false);
  assert.match(tooLarge.error, new RegExp(`${MAX_REPORT_RANGE_DAYS} days`));

  // Exact leap-year 366-day range allowed; 367 days rejected
  const leapYear = resolveCustomDateRange('01-01-2024', '31-12-2024', null, MID_MONTH_NOW);
  assert.equal(leapYear.ok, true);
  assert.equal(leapYear.dayCount, 366);
  const justOverLimit = resolveCustomDateRange('01-01-2024', '01-01-2025', null, MID_MONTH_NOW);
  assert.equal(justOverLimit.ok, false);
  assert.equal(justOverLimit.error.includes('367 days'), true);

  // Current month, leap Feb, and future month
  const febLeap = resolveMonthRange('02-2024', null, MID_MONTH_NOW);
  assert.equal(febLeap.ok, true);
  assert.equal(febLeap.dayCount, 29);

  const currMonth = resolveMonthRange('', null, MID_MONTH_NOW);
  assert.equal(currMonth.ok, true);
  assert.equal(currMonth.dayCount, 31);
  assert.equal(currMonth.label, 'Dec 2026');

  const futureMonth = resolveMonthRange('01-2027', null, MID_MONTH_NOW);
  assert.equal(futureMonth.ok, false);
  assert.match(futureMonth.error, /future month/i);
});

test('getUtcRangeForZonedDates handles DST timezone transitions cleanly', () => {
  // America/New_York spring forward day (2026-03-08 has 23 hours)
  const springDay = getUtcRangeForZonedDates(
    { year: 2026, month: 3, day: 8 },
    { year: 2026, month: 3, day: 8 },
    'America/New_York'
  );
  const springHours = (springDay.endUtc.getTime() - springDay.startUtc.getTime() + 1) / 3600000;
  assert.equal(springHours, 23);

  // America/New_York fall back day (2026-11-01 has 25 hours)
  const fallDay = getUtcRangeForZonedDates(
    { year: 2026, month: 11, day: 1 },
    { year: 2026, month: 11, day: 1 },
    'America/New_York'
  );
  const fallHours = (fallDay.endUtc.getTime() - fallDay.startUtc.getTime() + 1) / 3600000;
  assert.equal(fallHours, 25);
});

// ─── Category Aliases & Classification ───────────────────────────────────────

test('server categories util mirrors legacy aliases, investment detection, and income buckets', () => {
  assert.equal(normalizeCategory('Food', 'expense'), 'Food & Dining');
  assert.equal(normalizeCategory('Bills', 'expense'), 'Bills & Utilities');
  assert.equal(normalizeCategory('Investment', 'expense'), 'Investments');
  assert.equal(normalizeCategory('Investment', 'income'), 'Investment Returns');
  assert.equal(normalizeCategory('Others', 'expense'), 'Other');

  assert.equal(getDefaultBudgetCategory('Food'), 'Need');
  assert.equal(getDefaultBudgetCategory('Entertainment'), 'Want');
  assert.equal(getDefaultBudgetCategory('Investment'), 'Savings/Investment');

  assert.equal(isInvestmentCategory('Investment'), true);
  assert.equal(isInvestmentCategory('Other', 'Mutual Fund SIP'), true);
  assert.equal(isInvestmentTransaction({ type: 'expense', category: 'Food', budgetCategory: 'Savings/Investment' }), true);
  assert.equal(isInvestmentTransaction({ type: 'income', category: 'Investments' }), false);

  assert.equal(classifyIncomeBucket('Salary'), 'earned');
  assert.equal(classifyIncomeBucket('Dividends'), 'investmentPassive');
  assert.equal(classifyIncomeBucket('Refund / Cashback'), 'refunds');
  assert.equal(classifyIncomeBucket('Gift'), 'other');
});

// ─── Period Summary, Top Categories & Budget Calculations ────────────────────

test('calculatePeriodSummary separates income, consumption, and investments accurately', () => {
  const txns = [
    { type: 'income', category: 'Salary', amount: 50000 },
    { type: 'income', category: 'Refund / Cashback', amount: 500 },
    { type: 'expense', category: 'Food', amount: 3000, budgetCategory: 'Need' },
    { type: 'expense', category: 'Food & Dining', amount: 2000, budgetCategory: 'Need' },
    { type: 'expense', category: 'Bills', amount: 5000, budgetCategory: 'Need' },
    { type: 'expense', category: 'Investment', subcategory: 'Mutual Fund SIP', amount: 10000, budgetCategory: '' },
    { type: 'expense', category: 'Investments', subcategory: 'Stocks', amount: 5000, budgetCategory: 'Savings/Investment' },
  ];

  const summary = calculatePeriodSummary(txns);
  assert.equal(summary.totalIncome, 50500);
  assert.equal(summary.consumptionExpenses, 10000);
  assert.equal(summary.investments, 15000);
  assert.equal(summary.totalOutflows, 25000);
  assert.equal(summary.netBalance, 25500);
  assert.equal(summary.savingsAndInvestmentAmount, 40500);
  assert.equal(summary.transactionCount, 7);
  assert.equal(summary.incomeBreakdown.earned, 50000);
  assert.equal(summary.incomeBreakdown.refunds, 500);

  // Tie-break sorts alphabetically: Bills & Utilities (5000) before Food & Dining (5000)
  // Food + Food & Dining merged via alias normalization into count: 2
  assert.equal(summary.categories.consumption[0].category, 'Bills & Utilities');
  assert.equal(summary.categories.consumption[0].amount, 5000);
  assert.equal(summary.categories.consumption[0].count, 1);
  assert.equal(summary.categories.consumption[1].category, 'Food & Dining');
  assert.equal(summary.categories.consumption[1].amount, 5000);
  assert.equal(summary.categories.consumption[1].percentage, 50);
  assert.equal(summary.categories.consumption[1].count, 2);

  // Investments tracked separately by subcategory
  assert.equal(summary.categories.investments[0].category, 'Mutual Fund SIP');
  assert.equal(summary.categories.investments[0].amount, 10000);

  // Zero-income period yields null rates (never Infinity/NaN)
  const zeroIncome = calculatePeriodSummary([{ type: 'expense', category: 'Food', amount: 500 }]);
  assert.equal(zeroIncome.savingsRate, null);
  assert.equal(zeroIncome.consumptionRate, null);
  assert.equal(zeroIncome.investmentRate, null);
});

test('calculateTopCategories excludes investments from top consumption spending', () => {
  const txns = [
    { type: 'expense', category: 'Investments', subcategory: 'Mutual Fund SIP', amount: 50000 },
    { type: 'expense', category: 'Food & Dining', amount: 4000 },
    { type: 'expense', category: 'Bills', amount: 3000 },
    { type: 'expense', category: 'Transport', amount: 2000 },
    { type: 'expense', category: 'Shopping', amount: 1500 },
    { type: 'expense', category: 'Entertainment', amount: 1000 },
    { type: 'expense', category: 'Education', amount: 500 },
  ];

  const top = calculateTopCategories(txns, 5);
  assert.equal(top.topConsumption.length, 5);
  assert.equal(top.totalConsumptionCategories, 6);
  assert.equal(top.topConsumption[0].category, 'Food & Dining');
  assert.equal(top.consumptionExpenses, 12000);
  assert.equal(top.investments, 50000);
  assert.equal(top.topInvestments[0].category, 'Mutual Fund SIP');
});

test('calculateMonthlyBudgetSummary preserves 0 vs null and fixes savings-goal status wording', () => {
  const txns = [
    { type: 'income', category: 'Salary', amount: 40000 },
    { type: 'expense', category: 'Food', amount: 8000, budgetCategory: '' }, // default Need
    { type: 'expense', category: 'Shopping', amount: 7000, budgetCategory: 'Want' },
    { type: 'expense', category: 'Investment', amount: 10000, budgetCategory: '' }, // Savings/Investment
  ];

  // Positive targets: 15000 / 20000 budget (on_track), 10000 / 10000 savings (achieved)
  const pos = calculateMonthlyBudgetSummary(txns, { monthlyBudget: 20000, savingsGoal: 10000 });
  assert.equal(pos.spending.Need, 8000);
  assert.equal(pos.spending.Want, 7000);
  assert.equal(pos.spending['Savings/Investment'], 10000);
  assert.equal(pos.consumptionTotal, 15000);
  assert.equal(pos.budgetRemaining, 5000);
  assert.equal(pos.budgetUsedPercent, 75);
  assert.equal(pos.budgetStatus, 'on_track');
  assert.equal(pos.savingsGoalProgressPercent, 100);
  assert.equal(pos.savingsStatus, 'achieved');

  // Explicit 0 target is NOT replaced by 35000 / 10000
  const zero = calculateMonthlyBudgetSummary(txns, { monthlyBudget: 0, savingsGoal: 0 });
  assert.equal(zero.monthlyBudget, 0);
  assert.equal(zero.savingsGoal, 0);
  assert.equal(zero.budgetStatus, 'exceeded');
  assert.equal(zero.savingsStatus, 'zero_target');
  assert.equal(zero.budgetUsedPercent, null);

  // Null targets render as not_set
  const unset = calculateMonthlyBudgetSummary(txns, { monthlyBudget: null, savingsGoal: null });
  assert.equal(unset.monthlyBudget, null);
  assert.equal(unset.savingsGoal, null);
  assert.equal(unset.budgetStatus, 'not_set');
  assert.equal(unset.savingsStatus, 'not_set');

  // Whitespace string treated as null (not coerced to 0)
  const blankTarget = calculateMonthlyBudgetSummary(txns, { monthlyBudget: '   ', savingsGoal: ' ' });
  assert.equal(blankTarget.monthlyBudget, null);
  assert.equal(blankTarget.savingsGoal, null);

  // Verify message wording is positive when savings goal is close/achieved and handles 0 / null
  const msg = buildBudgetMessage(
    { preferences: { currency: 'INR' } },
    resolveMonthRange('', null, MID_MONTH_NOW),
    pos
  );
  assert.match(msg, /Goal achieved!/);
  assert.doesNotMatch(msg, /used most of your savings goal/i);

  const zeroMsg = buildBudgetMessage(
    { preferences: { currency: 'INR' } },
    resolveMonthRange('', null, MID_MONTH_NOW),
    zero
  );
  assert.match(zeroMsg, /Exceeded by/);
  assert.match(zeroMsg, /Savings Goal:<\/b> ₹0/);

  const unsetMsg = buildBudgetMessage(
    { preferences: { currency: 'INR' } },
    resolveMonthRange('', null, MID_MONTH_NOW),
    unset
  );
  assert.match(unsetMsg, /Monthly Budget:<\/b> Not set/);
  assert.match(unsetMsg, /Savings Goal:<\/b> Not set/);
});

// ─── Formatting Helpers ──────────────────────────────────────────────────────

test('formatPercent and formatSignedAmount avoid NaN, -0%, and +₹0', () => {
  assert.equal(formatPercent(null), '—');
  assert.equal(formatPercent(-0.001), '0%');
  assert.equal(formatPercent(25.36), '25.4%');
  assert.equal(formatSignedAmount(0.001, 'INR'), '₹0');
  assert.equal(formatSignedAmount(-500, 'USD'), '-$500');
  assert.equal(formatSignedAmount(500, 'USD'), '+$500');

  const emptyReport = buildPeriodReportMessage(
    { preferences: { currency: 'USD' } },
    resolveTodayRange(null, MID_MONTH_NOW),
    calculatePeriodSummary([])
  );
  assert.match(emptyReport, /No transactions recorded/);

  const emptyTop = buildTopCategoriesMessage(
    { preferences: { currency: 'INR' } },
    resolveMonthRange('', null, MID_MONTH_NOW),
    calculateTopCategories([])
  );
  assert.match(emptyTop, /No transactions recorded/);
});

// ─── Bot Dispatcher Tests for All 8 T2 Commands ──────────────────────────────

test('handleIncomingMessage routes all T2 commands with user isolation, currency, and validation', async () => {
  const sent = [];
  const mockBot = {
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true };
    },
  };

  const origFindOne = User.findOne;
  const origTxFind = Transaction.find;
  const capturedQueries = [];

  const linkedUser = {
    _id: 'user-t2-001',
    name: 'Omkar',
    email: 'omkar@example.com',
    preferences: { currency: 'USD', monthlyBudget: 1000, savingsGoal: 500 },
  };

  const sampleTxns = [
    { type: 'income', category: 'Salary', amount: 2000, date: '2026-12-15T05:00:00.000Z' },
    { type: 'expense', category: 'Food <Dining>', amount: 300, budgetCategory: 'Need', date: '2026-12-15T05:00:00.000Z' },
    { type: 'expense', category: 'Investments', subcategory: 'Stocks', amount: 450, budgetCategory: 'Savings/Investment', date: '2026-12-15T05:00:00.000Z' },
  ];

  try {
    User.findOne = async () => linkedUser;
    Transaction.find = (query) => {
      capturedQueries.push(query);
      return {
        select: () => ({
          lean: async () => sampleTxns,
        }),
      };
    };

    const commands = [
      { id: 101, text: '/today' },
      { id: 102, text: '/yesterday' },
      { id: 103, text: '/date 15-12-2026' },
      { id: 104, text: '/report 01-12-2026 15-12-2026' },
      { id: 105, text: '/month' },
      { id: 106, text: '/month 12-2026' },
      { id: 107, text: '/budget' },
      { id: 108, text: '/top' },
    ];

    for (const cmd of commands) {
      await handleIncomingMessage(
        mockBot,
        { chat: { id: 555, type: 'private' }, message_id: cmd.id, text: cmd.text },
        { now: MID_MONTH_NOW }
      );
    }

    assert.equal(sent.length, 8);
    assert.equal(capturedQueries.length, 8);
    // Every single DB query is scoped strictly to the linked user and a bounded date range
    for (const q of capturedQueries) {
      assert.equal(q.user, 'user-t2-001');
      assert.ok(q.date.$gte instanceof Date);
      assert.ok(q.date.$lte instanceof Date);
    }

    // HTML escaping + USD formatting + Investment separation + exact command query bounds
    assert.match(sent[0].text, /Today \(15 Dec 2026\)/);
    assert.match(sent[0].text, /\$2,000/);
    assert.match(sent[0].text, /Food &lt;Dining&gt;/);
    assert.match(sent[1].text, /Yesterday \(14 Dec 2026\)/);
    assert.equal(capturedQueries[1].date.$gte.toISOString(), '2026-12-13T18:30:00.000Z');
    assert.equal(capturedQueries[1].date.$lte.toISOString(), '2026-12-14T18:29:59.999Z');
    assert.match(sent[2].text, /15 Dec 2026/);
    assert.match(sent[3].text, /01 Dec 2026 – 15 Dec 2026/);
    assert.match(sent[4].text, /Dec 2026/);
    assert.equal(capturedQueries[4].date.$gte.toISOString(), '2026-11-30T18:30:00.000Z');
    assert.equal(capturedQueries[4].date.$lte.toISOString(), '2026-12-31T18:29:59.999Z');
    assert.match(sent[5].text, /Dec 2026/);
    assert.match(sent[6].text, /Monthly Budget:/);
    assert.match(sent[6].text, /\$450 \/ \$500 \(90%\)/);
    assert.match(sent[7].text, /Top Spending Categories/);
    assert.match(sent[7].text, /Investments \(excluded above\)/);

    // Validation replies without DB transaction queries
    const queryCountBeforeErrors = capturedQueries.length;
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 555, type: 'private' }, message_id: 200, text: '/today extra' },
      { now: MID_MONTH_NOW }
    );
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 555, type: 'private' }, message_id: 201, text: '/date' },
      { now: MID_MONTH_NOW }
    );
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 555, type: 'private' }, message_id: 202, text: '/report 15-12-2026 01-12-2026' },
      { now: MID_MONTH_NOW }
    );
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 555, type: 'private' }, message_id: 203, text: '/month 01-2027' },
      { now: MID_MONTH_NOW }
    );
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 555, type: 'private' }, message_id: 204, text: '/budget extra' },
      { now: MID_MONTH_NOW }
    );
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 555, type: 'private' }, message_id: 205, text: '/top extra' },
      { now: MID_MONTH_NOW }
    );

    assert.equal(capturedQueries.length, queryCountBeforeErrors); // zero DB transaction queries on invalid inputs
    assert.match(sent[8].text, /Usage:/);
    assert.match(sent[9].text, /Usage:/);
    assert.match(sent[10].text, /cannot be after/i);
    assert.match(sent[11].text, /future month/i);
    assert.match(sent[12].text, /Usage:/);
    assert.match(sent[13].text, /Usage:/);

    // Unlinked user receives link-required message for T2 command
    User.findOne = async () => null;
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 666, type: 'private' }, message_id: 299, text: '/today' },
      { now: MID_MONTH_NOW }
    );
    assert.match(sent[14].text, /not linked/i);

    // Group chat blocked for T2 command
    await handleIncomingMessage(
      mockBot,
      { chat: { id: -500, type: 'supergroup' }, message_id: 300, text: '/today' },
      { now: MID_MONTH_NOW }
    );
    assert.match(sent[15].text, /Private chat required/i);
  } finally {
    User.findOne = origFindOne;
    Transaction.find = origTxFind;
  }
});
