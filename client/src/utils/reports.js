import {
  normalizeCategory,
  isInvestmentCategory,
  getIncomeType,
} from './categories.js';
import { formatCurrency } from './currency.js';
import { parseLocalDate, getLocalDateInputValue } from './date.js';

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const REPORT_PERIODS = [
  { value: 'this-month', label: 'This Month' },
  { value: 'last-month', label: 'Last Month' },
  { value: 'last-3-months', label: 'Last 3 Months' },
  { value: 'last-6-months', label: 'Last 6 Months' },
  { value: 'this-year', label: 'This Year' },
  { value: 'last-year', label: 'Last Year' },
  { value: 'all-time', label: 'All Time' },
  { value: 'custom', label: 'Custom Range' },
];

export const isInvestmentTransaction = (tx) => {
  if (!tx || tx.type !== 'expense') return false;
  return (
    isInvestmentCategory(tx.category, tx.subcategory) ||
    tx.budgetCategory === 'Savings/Investment'
  );
};

export const classifyIncomeBucket = (category) => {
  const type = getIncomeType(category);
  if (type === 'earned') return 'earned';
  if (type === 'investment' || type === 'passive') return 'investmentPassive';
  if (type === 'inflow_adjustment') return 'refunds';
  return 'other';
};

export const formatPercent = (value, decimals = 1) => {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(decimals));
  return `${Object.is(rounded, -0) ? 0 : rounded}%`;
};

const monthKey = (year, month) => `${year}-${String(month + 1).padStart(2, '0')}`;
const monthLabel = (year, month) => `${MONTH_SHORT[month]} ${year}`;
const shortMonthLabel = (year, month) => `${MONTH_SHORT[month]} '${String(year).slice(-2)}`;

const startOfMonthLocal = (year, month) => new Date(year, month, 1);
const endOfMonthLocal = (year, month) => new Date(year, month + 1, 0);

const enumerateMonths = (startDate, endDate) => {
  const list = [];
  let y = startDate.getFullYear();
  let m = startDate.getMonth();
  const endY = endDate.getFullYear();
  const endM = endDate.getMonth();
  while (y < endY || (y === endY && m <= endM)) {
    list.push({
      year: y,
      month: m,
      key: monthKey(y, m),
      label: monthLabel(y, m),
      shortLabel: shortMonthLabel(y, m),
      income: 0,
      consumption: 0,
      investments: 0,
      totalOutflows: 0,
    });
    m += 1;
    if (m > 11) {
      m = 0;
      y += 1;
    }
  }
  return list;
};

const diffCalendarDaysInclusive = (start, end) => {
  const sUtc = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const eUtc = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate());
  return Math.round((eUtc - sUtc) / 86400000) + 1;
};

const formatDateShort = (date) =>
  `${String(date.getDate()).padStart(2, '0')} ${MONTH_SHORT[date.getMonth()]} ${date.getFullYear()}`;

/**
 * Resolves a report period string to local calendar start/end dates and metadata.
 */
export const resolveReportDateRange = (
  period,
  { customStart = '', customEnd = '', transactions = [], referenceDate = new Date() } = {}
) => {
  const ref = parseLocalDate(referenceDate) || new Date();
  const y = ref.getFullYear();
  const m = ref.getMonth();

  switch (period) {
    case 'this-month': {
      const start = startOfMonthLocal(y, m);
      const end = endOfMonthLocal(y, m);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label: monthLabel(y, m),
        monthCount: 1,
        granularity: 'daily',
      };
    }
    case 'last-month': {
      const start = startOfMonthLocal(y, m - 1);
      const end = endOfMonthLocal(y, m - 1);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label: monthLabel(start.getFullYear(), start.getMonth()),
        monthCount: 1,
        granularity: 'daily',
      };
    }
    case 'last-3-months': {
      const start = startOfMonthLocal(y, m - 2);
      const end = endOfMonthLocal(y, m);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label: `${monthLabel(start.getFullYear(), start.getMonth())} – ${monthLabel(y, m)}`,
        monthCount: 3,
        granularity: 'monthly',
      };
    }
    case 'last-6-months': {
      const start = startOfMonthLocal(y, m - 5);
      const end = endOfMonthLocal(y, m);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label: `${monthLabel(start.getFullYear(), start.getMonth())} – ${monthLabel(y, m)}`,
        monthCount: 6,
        granularity: 'monthly',
      };
    }
    case 'this-year': {
      const start = startOfMonthLocal(y, 0);
      const end = endOfMonthLocal(y, 11);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label: `${y}`,
        monthCount: 12,
        granularity: 'monthly',
      };
    }
    case 'last-year': {
      const start = startOfMonthLocal(y - 1, 0);
      const end = endOfMonthLocal(y - 1, 11);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label: `${y - 1}`,
        monthCount: 12,
        granularity: 'monthly',
      };
    }
    case 'all-time': {
      const validDates = transactions
        .map((t) => parseLocalDate(t?.date))
        .filter(Boolean)
        .sort((a, b) => a.getTime() - b.getTime());

      if (validDates.length === 0) {
        const start = startOfMonthLocal(y, m);
        const end = endOfMonthLocal(y, m);
        return {
          start,
          end,
          isValid: true,
          error: null,
          label: 'All Time',
          monthCount: 1,
          granularity: 'monthly',
        };
      }

      const earliest = validDates[0];
      const latest = validDates[validDates.length - 1];
      const start = startOfMonthLocal(earliest.getFullYear(), earliest.getMonth());
      const end = endOfMonthLocal(latest.getFullYear(), latest.getMonth());
      const months = enumerateMonths(start, end);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label:
          months.length === 1
            ? monthLabel(start.getFullYear(), start.getMonth())
            : `${monthLabel(start.getFullYear(), start.getMonth())} – ${monthLabel(end.getFullYear(), end.getMonth())}`,
        monthCount: months.length,
        granularity: 'monthly',
      };
    }
    case 'custom': {
      const start = parseLocalDate(customStart);
      const end = parseLocalDate(customEnd);
      if (!customStart || !customEnd) {
        return {
          start: null,
          end: null,
          isValid: false,
          error: 'Select both a start date and an end date.',
          label: 'Custom Range',
          monthCount: 0,
          granularity: 'monthly',
        };
      }
      if (!start || !end) {
        return {
          start: null,
          end: null,
          isValid: false,
          error: 'Enter valid calendar dates for the custom range.',
          label: 'Custom Range',
          monthCount: 0,
          granularity: 'monthly',
        };
      }
      if (start.getTime() > end.getTime()) {
        return {
          start: null,
          end: null,
          isValid: false,
          error: 'Start date must be on or before the end date.',
          label: 'Custom Range',
          monthCount: 0,
          granularity: 'monthly',
        };
      }
      const months = enumerateMonths(start, end);
      const days = diffCalendarDaysInclusive(start, end);
      return {
        start,
        end,
        isValid: true,
        error: null,
        label:
          start.getTime() === end.getTime()
            ? formatDateShort(start)
            : `${formatDateShort(start)} – ${formatDateShort(end)}`,
        monthCount: months.length,
        granularity: days <= 45 ? 'daily' : 'monthly',
      };
    }
    default:
      return resolveReportDateRange('last-6-months', { referenceDate: ref });
  }
};

export const getDefaultCustomRange = (referenceDate = new Date()) => {
  const ref = parseLocalDate(referenceDate) || new Date();
  const start = new Date(ref.getFullYear(), ref.getMonth(), 1);
  return {
    start: getLocalDateInputValue(start),
    end: getLocalDateInputValue(ref),
  };
};

export const filterTransactionsByRange = (transactions = [], start, end) => {
  if (!start || !end) return [];
  const sTime = start.getTime();
  const eTime = end.getTime();
  return transactions.filter((tx) => {
    const d = parseLocalDate(tx?.date);
    if (!d) return false;
    const t = d.getTime();
    return t >= sTime && t <= eTime;
  });
};

const computeMetricMoM = (current, previous) => {
  const delta = current - previous;
  if (previous === 0 && current === 0) {
    return { current, previous, delta: 0, percentChange: null, status: 'none' };
  }
  if (previous === 0 && current > 0) {
    return { current, previous, delta, percentChange: null, status: 'new' };
  }
  if (previous > 0 && current === 0) {
    return { current, previous, delta, percentChange: -100, status: 'cleared' };
  }
  if (delta === 0) {
    return { current, previous, delta: 0, percentChange: 0, status: 'unchanged' };
  }
  return {
    current,
    previous,
    delta,
    percentChange: (delta / previous) * 100,
    status: delta > 0 ? 'increased' : 'decreased',
  };
};

const buildCategoryArray = (totalsMap, totalAmount) =>
  Array.from(totalsMap.entries())
    .map(([category, meta]) => ({
      category,
      amount: meta.amount,
      isInvestment: Boolean(meta.isInvestment),
      percentage: totalAmount > 0 ? (meta.amount / totalAmount) * 100 : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

const formatMoMText = ({
  metricLabel,
  metric,
  currentLabel,
  previousLabel,
  currency,
  increaseTone,
  decreaseTone,
}) => {
  const pctAbs = metric.percentChange !== null ? formatPercent(Math.abs(metric.percentChange), 1) : null;
  switch (metric.status) {
    case 'none':
      return {
        tone: 'neutral',
        title: `${metricLabel}: No activity in ${previousLabel} or ${currentLabel}`,
        description: `Neither ${previousLabel} nor ${currentLabel} has recorded ${metricLabel.toLowerCase()}.`,
      };
    case 'new':
      return {
        tone: increaseTone === 'positive' ? 'positive' : 'info',
        title: `${metricLabel} recorded in ${currentLabel}: ${formatCurrency(metric.current, currency)}`,
        description: `No ${metricLabel.toLowerCase()} was recorded in ${previousLabel}, so a percentage change cannot be calculated.`,
      };
    case 'cleared':
      return {
        tone: decreaseTone,
        title: `${metricLabel} dropped to ${formatCurrency(0, currency)} in ${currentLabel}`,
        description: `Down from ${formatCurrency(metric.previous, currency)} in ${previousLabel} (-100%).`,
      };
    case 'unchanged':
      return {
        tone: 'neutral',
        title: `${metricLabel} unchanged from ${previousLabel} to ${currentLabel}`,
        description: `Remained steady at ${formatCurrency(metric.current, currency)} across both months.`,
      };
    case 'increased':
      return {
        tone: increaseTone,
        title: `${metricLabel} increased by ${pctAbs} (${currentLabel} vs ${previousLabel})`,
        description: `Rose from ${formatCurrency(metric.previous, currency)} to ${formatCurrency(metric.current, currency)} (+${formatCurrency(metric.delta, currency)}).`,
      };
    case 'decreased':
      return {
        tone: decreaseTone,
        title: `${metricLabel} decreased by ${pctAbs} (${currentLabel} vs ${previousLabel})`,
        description: `Fell from ${formatCurrency(metric.previous, currency)} to ${formatCurrency(metric.current, currency)} (${formatCurrency(metric.delta, currency)}).`,
      };
    default:
      return null;
  }
};

/**
 * Builds structured insights from computed report data.
 */
export const buildInsights = ({ stats, categories, mom, currency = 'INR', rangeLabel = '' }) => {
  const insights = [];
  const {
    totalIncome,
    consumptionExpenses,
    investments,
    totalOutflows,
    netBalance,
    savingsAndInvestmentAmount,
    savingsRate,
    consumptionRate,
    investmentRate,
    incomeBreakdown,
    transactionCount,
  } = stats;

  if (transactionCount === 0) {
    return insights;
  }

  // 1. Income / Savings & Investment / Deficit / Break-even status
  if (totalIncome === 0) {
    if (totalOutflows > 0) {
      insights.push({
        id: 'zero-income',
        tone: 'warning',
        iconKey: 'alert',
        title: 'No income recorded in this period',
        description: `Percentage-based rates show "—" because total income is ${formatCurrency(0, currency)}. Outflows totaled ${formatCurrency(totalOutflows, currency)}${investments > 0 ? ` (${formatCurrency(consumptionExpenses, currency)} consumption + ${formatCurrency(investments, currency)} invested)` : ''}.`,
      });
    }
  } else if (consumptionExpenses > totalIncome) {
    insights.push({
      id: 'savings-deficit',
      tone: 'danger',
      iconKey: 'trendingDown',
      title: `Spending deficit: ${formatPercent(savingsRate)} savings & investment rate`,
      description: `Consumption expenses (${formatCurrency(consumptionExpenses, currency)}) exceeded total income (${formatCurrency(totalIncome, currency)}) by ${formatCurrency(consumptionExpenses - totalIncome, currency)}.${investments > 0 ? ` Investments added ${formatCurrency(investments, currency)}, bringing net balance to ${formatCurrency(netBalance, currency)}.` : ''}`,
    });
  } else if (consumptionExpenses === totalIncome) {
    if (investments > 0) {
      insights.push({
        id: 'savings-breakeven-invested',
        tone: 'warning',
        iconKey: 'minus',
        title: 'Break-even on consumption with funded investments',
        description: `Consumption consumed 100% of income (${formatCurrency(totalIncome, currency)}). Your ${formatCurrency(investments, currency)} in investments resulted in a net cash flow of ${formatCurrency(netBalance, currency)}.`,
      });
    } else {
      insights.push({
        id: 'savings-breakeven',
        tone: 'warning',
        iconKey: 'minus',
        title: 'Break-even: 0% savings & investment rate',
        description: `Your consumption expenses matched your total income of ${formatCurrency(totalIncome, currency)}. Consider setting aside a buffer.`,
      });
    }
  } else if (netBalance < 0 && investments > 0) {
    insights.push({
      id: 'cashflow-negative-invested',
      tone: 'info',
      iconKey: 'investment',
      title: `Savings & investment rate is ${formatPercent(savingsRate)}, but net cash flow is ${formatCurrency(netBalance, currency)}`,
      description: `You invested ${formatCurrency(investments, currency)} while surplus after consumption was ${formatCurrency(savingsAndInvestmentAmount, currency)} (funded beyond this period's income).`,
    });
  } else if (savingsRate >= 25) {
    insights.push({
      id: 'savings-strong',
      tone: 'positive',
      iconKey: 'check',
      title: `Strong savings & investment rate: ${formatPercent(savingsRate)}`,
      description: `You retained ${formatCurrency(savingsAndInvestmentAmount, currency)} of income (${formatCurrency(investments, currency)} invested + ${formatCurrency(netBalance, currency)} net cash surplus). Consumption took ${formatPercent(consumptionRate)}.`,
    });
  } else {
    insights.push({
      id: 'savings-positive',
      tone: 'info',
      iconKey: 'target',
      title: `Positive savings & investment rate: ${formatPercent(savingsRate)}`,
      description: `Retained ${formatCurrency(savingsAndInvestmentAmount, currency)} (${formatCurrency(investments, currency)} invested + ${formatCurrency(netBalance, currency)} unspent cash). Aiming above 20–25% helps build long-term resilience.`,
    });
  }

  // 2. Investments separated from consumption
  if (investments > 0) {
    const shareText =
      totalIncome > 0
        ? `${formatPercent(investmentRate)} of total income`
        : `${totalOutflows > 0 ? formatPercent((investments / totalOutflows) * 100) : '—'} of total outflows`;
    insights.push({
      id: 'investments-separate',
      tone: 'investment',
      iconKey: 'investment',
      title: `Investments tracked separately: ${formatCurrency(investments, currency)}`,
      description: `Accounts for ${shareText} and is excluded from consumption spending and highest-spending warnings.`,
    });
  }

  // 3. Income classification breakdown (only show meaningful non-earned buckets or mix)
  if (totalIncome > 0) {
    if (incomeBreakdown.investmentPassive > 0) {
      insights.push({
        id: 'income-investment-passive',
        tone: 'info',
        iconKey: 'layers',
        title: `Investment & Passive Income: ${formatCurrency(incomeBreakdown.investmentPassive, currency)}`,
        description: `${formatPercent((incomeBreakdown.investmentPassive / totalIncome) * 100)} of total income (returns, interest, dividends, or rental inflows), kept separate from earned income.`,
      });
    }
    if (incomeBreakdown.refunds > 0) {
      insights.push({
        id: 'income-refunds',
        tone: 'neutral',
        iconKey: 'refresh',
        title: `Refunds & Reimbursements: ${formatCurrency(incomeBreakdown.refunds, currency)}`,
        description: `${formatPercent((incomeBreakdown.refunds / totalIncome) * 100)} of total inflows — distinguished from earned income (${formatCurrency(incomeBreakdown.earned, currency)}).`,
      });
    }
    if (incomeBreakdown.other > 0) {
      insights.push({
        id: 'income-other',
        tone: 'neutral',
        iconKey: 'wallet',
        title: `Other Inflows: ${formatCurrency(incomeBreakdown.other, currency)}`,
        description: `${formatPercent((incomeBreakdown.other / totalIncome) * 100)} of total inflows (gifts, allowances, or uncategorized inflows).`,
      });
    }
  }

  // 4. Highest consumption spending category (never Investments!)
  if (categories.consumption.length > 0) {
    const top = categories.consumption[0];
    const isHighShare = top.percentage >= 35;
    insights.push({
      id: 'top-consumption',
      tone: isHighShare ? 'warning' : 'neutral',
      iconKey: isHighShare ? 'alert' : 'pie',
      title: `Highest consumption category: ${top.category}`,
      description: `${formatCurrency(top.amount, currency)} (${formatPercent(top.percentage)} of consumption spending${rangeLabel ? ` in ${rangeLabel}` : ''})${isHighShare ? ' — consider reviewing this category.' : '.'}`,
    });
  }

  // 5. Entertainment spending insight (strictly vs consumption expenses)
  const entertainment = categories.consumption.find(
    (c) => c.category.toLowerCase() === 'entertainment'
  );
  if (entertainment && consumptionExpenses > 0) {
    const pct = entertainment.percentage;
    let tone = 'positive';
    let assessment = 'well balanced';
    if (pct > 25) {
      tone = 'warning';
      assessment = 'elevated';
    } else if (pct > 15) {
      tone = 'info';
      assessment = 'moderate';
    }
    insights.push({
      id: 'entertainment-share',
      tone,
      iconKey: 'activity',
      title: `Entertainment spending is ${assessment} (${formatPercent(pct)})`,
      description: `${formatCurrency(entertainment.amount, currency)} of consumption expenses (investments excluded).`,
    });
  }

  // 6. Consecutive calendar-month MoM comparisons (only when >= 2 calendar months exist)
  if (mom) {
    const incomeInsight = formatMoMText({
      metricLabel: 'Income',
      metric: mom.income,
      currentLabel: mom.currentLabel,
      previousLabel: mom.previousLabel,
      currency,
      increaseTone: 'positive',
      decreaseTone: 'warning',
    });
    if (incomeInsight) {
      insights.push({
        id: 'mom-income',
        iconKey: mom.income.status === 'decreased' || mom.income.status === 'cleared' ? 'trendingDown' : 'trendingUp',
        ...incomeInsight,
      });
    }

    const consumptionInsight = formatMoMText({
      metricLabel: 'Consumption expenses',
      metric: mom.consumption,
      currentLabel: mom.currentLabel,
      previousLabel: mom.previousLabel,
      currency,
      increaseTone: 'warning',
      decreaseTone: 'positive',
    });
    if (consumptionInsight) {
      insights.push({
        id: 'mom-consumption',
        iconKey: mom.consumption.status === 'increased' ? 'alert' : mom.consumption.status === 'decreased' || mom.consumption.status === 'cleared' ? 'check' : 'minus',
        ...consumptionInsight,
      });
    }

    if (mom.investments.current > 0 || mom.investments.previous > 0) {
      const investmentInsight = formatMoMText({
        metricLabel: 'Investments',
        metric: mom.investments,
        currentLabel: mom.currentLabel,
        previousLabel: mom.previousLabel,
        currency,
        increaseTone: 'positive',
        decreaseTone: 'info',
      });
      if (investmentInsight) {
        insights.push({
          id: 'mom-investments',
          iconKey: 'investment',
          ...investmentInsight,
        });
      }
    }
  }

  return insights;
};

/**
 * Full report pipeline from raw transactions + period settings.
 */
export const buildReportData = (
  allTransactions = [],
  period = 'last-6-months',
  { customStart = '', customEnd = '', currency = 'INR', referenceDate = new Date() } = {}
) => {
  const safeList = Array.isArray(allTransactions) ? allTransactions : [];
  const totalTransactionCount = safeList.filter((t) => Boolean(parseLocalDate(t?.date))).length;

  const range = resolveReportDateRange(period, {
    customStart,
    customEnd,
    transactions: safeList,
    referenceDate,
  });

  if (!range.isValid) {
    return {
      range,
      totalTransactionCount,
      filteredTransactions: [],
      stats: {
        totalIncome: 0,
        consumptionExpenses: 0,
        investments: 0,
        totalOutflows: 0,
        netBalance: 0,
        savingsAndInvestmentAmount: 0,
        savingsRate: null,
        consumptionRate: null,
        investmentRate: null,
        incomeBreakdown: { earned: 0, investmentPassive: 0, refunds: 0, other: 0 },
        transactionCount: 0,
      },
      chart: {
        granularity: 'monthly',
        labels: [],
        income: [],
        consumption: [],
        investments: [],
        monthBuckets: [],
      },
      categories: { consumption: [], all: [], investments: [] },
      mom: null,
      insights: [],
    };
  }

  const filteredTransactions = filterTransactionsByRange(safeList, range.start, range.end);

  let totalIncome = 0;
  let consumptionExpenses = 0;
  let investments = 0;
  const incomeBreakdown = {
    earned: 0,
    investmentPassive: 0,
    refunds: 0,
    other: 0,
  };

  const consumptionMap = new Map();
  const allOutflowsMap = new Map();
  const investmentsMap = new Map();

  filteredTransactions.forEach((tx) => {
    const amt = Number(tx?.amount) || 0;
    if (tx.type === 'income') {
      totalIncome += amt;
      const bucket = classifyIncomeBucket(tx.category);
      incomeBreakdown[bucket] += amt;
    } else if (tx.type === 'expense') {
      const isInv = isInvestmentTransaction(tx);
      const normCat = normalizeCategory(tx.category, 'expense');

      const existingAll = allOutflowsMap.get(normCat) || { amount: 0, isInvestment: isInv };
      existingAll.amount += amt;
      if (isInv) existingAll.isInvestment = true;
      allOutflowsMap.set(normCat, existingAll);

      if (isInv) {
        investments += amt;
        const invLabel = tx.subcategory?.trim() || normCat;
        const existingInv = investmentsMap.get(invLabel) || { amount: 0, isInvestment: true };
        existingInv.amount += amt;
        investmentsMap.set(invLabel, existingInv);
      } else {
        consumptionExpenses += amt;
        const existingCons = consumptionMap.get(normCat) || { amount: 0, isInvestment: false };
        existingCons.amount += amt;
        consumptionMap.set(normCat, existingCons);
      }
    }
  });

  const totalOutflows = consumptionExpenses + investments;
  const netBalance = totalIncome - consumptionExpenses - investments;
  const savingsAndInvestmentAmount = totalIncome - consumptionExpenses;
  const savingsRate = totalIncome > 0 ? (savingsAndInvestmentAmount / totalIncome) * 100 : null;
  const consumptionRate = totalIncome > 0 ? (consumptionExpenses / totalIncome) * 100 : null;
  const investmentRate = totalIncome > 0 ? (investments / totalIncome) * 100 : null;

  const stats = {
    totalIncome,
    consumptionExpenses,
    investments,
    totalOutflows,
    netBalance,
    savingsAndInvestmentAmount,
    savingsRate,
    consumptionRate,
    investmentRate,
    incomeBreakdown,
    transactionCount: filteredTransactions.length,
  };

  // Build calendar-month buckets (always zero-filled, consecutive) for MoM + monthly chart
  const monthBuckets = enumerateMonths(range.start, range.end);
  const monthBucketMap = new Map(monthBuckets.map((b) => [b.key, b]));

  filteredTransactions.forEach((tx) => {
    const d = parseLocalDate(tx?.date);
    if (!d) return;
    const bucket = monthBucketMap.get(monthKey(d.getFullYear(), d.getMonth()));
    if (!bucket) return;
    const amt = Number(tx?.amount) || 0;
    if (tx.type === 'income') {
      bucket.income += amt;
    } else if (tx.type === 'expense') {
      if (isInvestmentTransaction(tx)) bucket.investments += amt;
      else bucket.consumption += amt;
      bucket.totalOutflows += amt;
    }
  });

  let chart;
  if (range.granularity === 'daily') {
    const dailyBuckets = [];
    const cursor = new Date(range.start.getFullYear(), range.start.getMonth(), range.start.getDate());
    const endTime = range.end.getTime();
    const isSingleMonth =
      range.start.getFullYear() === range.end.getFullYear() &&
      range.start.getMonth() === range.end.getMonth();

    while (cursor.getTime() <= endTime) {
      const key = getLocalDateInputValue(cursor);
      const label = isSingleMonth
        ? String(cursor.getDate())
        : `${cursor.getDate()} ${MONTH_SHORT[cursor.getMonth()]}`;
      dailyBuckets.push({ key, label, income: 0, consumption: 0, investments: 0 });
      cursor.setDate(cursor.getDate() + 1);
    }
    const dayMap = new Map(dailyBuckets.map((b) => [b.key, b]));
    filteredTransactions.forEach((tx) => {
      const d = parseLocalDate(tx?.date);
      if (!d) return;
      const bucket = dayMap.get(getLocalDateInputValue(d));
      if (!bucket) return;
      const amt = Number(tx?.amount) || 0;
      if (tx.type === 'income') bucket.income += amt;
      else if (tx.type === 'expense') {
        if (isInvestmentTransaction(tx)) bucket.investments += amt;
        else bucket.consumption += amt;
      }
    });
    chart = {
      granularity: 'daily',
      labels: dailyBuckets.map((b) => b.label),
      income: dailyBuckets.map((b) => b.income),
      consumption: dailyBuckets.map((b) => b.consumption),
      investments: dailyBuckets.map((b) => b.investments),
      monthBuckets,
    };
  } else {
    chart = {
      granularity: 'monthly',
      labels: monthBuckets.map((b) =>
        monthBuckets.length > 6 ? b.shortLabel : b.label
      ),
      income: monthBuckets.map((b) => b.income),
      consumption: monthBuckets.map((b) => b.consumption),
      investments: monthBuckets.map((b) => b.investments),
      monthBuckets,
    };
  }

  const categories = {
    consumption: buildCategoryArray(consumptionMap, consumptionExpenses),
    all: buildCategoryArray(allOutflowsMap, totalOutflows),
    investments: buildCategoryArray(investmentsMap, investments),
  };

  // MoM comparison strictly when >= 2 consecutive calendar months are in the selected range
  let mom = null;
  if (monthBuckets.length >= 2) {
    const curr = monthBuckets[monthBuckets.length - 1];
    const prev = monthBuckets[monthBuckets.length - 2];
    mom = {
      currentLabel: curr.label,
      previousLabel: prev.label,
      income: computeMetricMoM(curr.income, prev.income),
      consumption: computeMetricMoM(curr.consumption, prev.consumption),
      investments: computeMetricMoM(curr.investments, prev.investments),
    };
  }

  const insights = buildInsights({
    stats,
    categories,
    mom,
    currency,
    rangeLabel: range.label,
  });

  return {
    range,
    totalTransactionCount,
    filteredTransactions,
    stats,
    chart,
    categories,
    mom,
    insights,
  };
};
