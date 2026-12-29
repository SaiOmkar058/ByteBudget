import { getCalendarDaysUntil, parseLocalDate } from './date.js';

/**
 * Pure validation, sorting, and summary helpers for Subscriptions & Debt Tracker.
 */

export const sortSubscriptionsByDueDate = (list = []) =>
  [...list].sort((a, b) => {
    const aDate = parseLocalDate(a?.nextDueDate);
    const bDate = parseLocalDate(b?.nextDueDate);
    if (!aDate && !bDate) return 0;
    if (!aDate) return 1;
    if (!bDate) return -1;
    return aDate.getTime() - bDate.getTime();
  });

export const computeSubscriptionTotals = (subscriptions = []) => {
  const active = subscriptions.filter((s) => Boolean(s?.isActive));
  const totalMonthly = active.reduce((sum, s) => {
    const amt = Number(s?.amount) || 0;
    return sum + (s?.billingCycle === 'yearly' ? amt / 12 : amt);
  }, 0);
  const totalYearly = active.reduce((sum, s) => {
    const amt = Number(s?.amount) || 0;
    return sum + (s?.billingCycle === 'monthly' ? amt * 12 : amt);
  }, 0);
  return {
    activeCount: active.length,
    totalMonthly,
    totalYearly,
  };
};

export const getSubscriptionDueMeta = (dateStr, referenceDate = new Date()) => {
  const days = getCalendarDaysUntil(dateStr, referenceDate);
  if (days === null) {
    return { days: null, status: 'unknown', label: 'No due date' };
  }
  if (days < 0) {
    return { days, status: 'overdue', label: `Overdue ${Math.abs(days)}d` };
  }
  if (days === 0) {
    return { days: 0, status: 'due-soon', label: 'Due Today' };
  }
  if (days <= 7) {
    return { days, status: 'due-soon', label: `Due in ${days}d` };
  }
  return { days, status: 'upcoming', label: `Due in ${days}d` };
};

export const validateSubscriptionForm = (form = {}) => {
  const name = String(form.name ?? '').trim();
  if (!name) {
    return { valid: false, field: 'name', error: 'Please enter a service name.' };
  }

  const rawAmount = String(form.amount ?? '').trim();
  const amount = Number(rawAmount);
  if (rawAmount === '' || !Number.isFinite(amount) || amount <= 0) {
    return {
      valid: false,
      field: 'amount',
      error: 'Please enter a valid amount greater than 0.',
    };
  }

  const billingCycle = form.billingCycle === 'yearly' ? 'yearly' : 'monthly';
  const category = String(form.category ?? '').trim() || 'Entertainment';
  const nextDueDate = String(form.nextDueDate ?? '').trim();
  if (!nextDueDate || !parseLocalDate(nextDueDate)) {
    return {
      valid: false,
      field: 'nextDueDate',
      error: 'Please select a valid next due date.',
    };
  }

  return {
    valid: true,
    field: null,
    error: null,
    payload: {
      name,
      amount,
      billingCycle,
      category,
      nextDueDate,
      isActive: Boolean(form.isActive),
    },
  };
};

const isMissingInput = (value) =>
  value === '' || value === null || value === undefined || String(value).trim() === '';

export const validateDebtForm = (form = {}) => {
  const name = String(form.name ?? '').trim();
  if (!name) {
    return { valid: false, field: 'name', error: 'Please enter a loan or debt name.' };
  }

  const type = String(form.type ?? '').trim();
  if (!type) {
    return { valid: false, field: 'type', error: 'Please select a loan or debt type.' };
  }

  if (isMissingInput(form.principalAmount)) {
    return {
      valid: false,
      field: 'principalAmount',
      error: 'Please enter a principal amount.',
    };
  }
  const principalAmount = Number(form.principalAmount);
  if (!Number.isFinite(principalAmount) || principalAmount <= 0) {
    return {
      valid: false,
      field: 'principalAmount',
      error: 'Principal amount must be greater than 0.',
    };
  }

  // Note: 0% interest (No-Cost EMI / Consumer EMI) is valid and MUST be allowed!
  if (isMissingInput(form.interestRate)) {
    return {
      valid: false,
      field: 'interestRate',
      error: 'Please enter an interest rate (use 0 for 0% / No-Cost EMI).',
    };
  }
  const interestRate = Number(form.interestRate);
  if (!Number.isFinite(interestRate) || interestRate < 0) {
    return {
      valid: false,
      field: 'interestRate',
      error: 'Interest rate must be 0 or greater.',
    };
  }

  if (isMissingInput(form.emiAmount)) {
    return { valid: false, field: 'emiAmount', error: 'Please enter a monthly EMI amount.' };
  }
  const emiAmount = Number(form.emiAmount);
  if (!Number.isFinite(emiAmount) || emiAmount <= 0) {
    return {
      valid: false,
      field: 'emiAmount',
      error: 'Monthly EMI amount must be greater than 0.',
    };
  }

  if (isMissingInput(form.totalEMIs)) {
    return { valid: false, field: 'totalEMIs', error: 'Please enter total EMIs.' };
  }
  const totalEMIs = Number(form.totalEMIs);
  if (!Number.isInteger(totalEMIs) || totalEMIs < 1) {
    return {
      valid: false,
      field: 'totalEMIs',
      error: 'Total EMIs must be a whole number of at least 1.',
    };
  }

  const emisPaid = isMissingInput(form.emisPaid) ? 0 : Number(form.emisPaid);
  if (!Number.isInteger(emisPaid) || emisPaid < 0) {
    return {
      valid: false,
      field: 'emisPaid',
      error: 'EMIs already paid must be a whole number of 0 or greater.',
    };
  }
  if (emisPaid > totalEMIs) {
    return {
      valid: false,
      field: 'emisPaid',
      error: `EMIs already paid (${emisPaid}) cannot exceed total EMIs (${totalEMIs}).`,
    };
  }

  const payload = {
    name,
    type,
    principalAmount,
    interestRate,
    totalEMIs,
    emisPaid,
    emiAmount,
    automateEMI: Boolean(form.automateEMI),
  };

  // Omit empty startDate so Mongoose preserves existing value / applies default Date.now
  const startDate = String(form.startDate ?? '').trim();
  if (startDate) {
    if (!parseLocalDate(startDate)) {
      return {
        valid: false,
        field: 'startDate',
        error: 'Please select a valid loan start date.',
      };
    }
    payload.startDate = startDate;
  }

  return { valid: true, field: null, error: null, payload };
};

export const computeDebtProgress = (debt = {}) => {
  const paid = Math.max(0, Number(debt.emisPaid) || 0);
  const total = Math.max(1, Number(debt.totalEMIs) || 1);
  const emiAmount = Math.max(0, Number(debt.emiAmount) || 0);
  const remaining = Math.max(total - paid, 0);
  const progressPct = Math.min((paid / total) * 100, 100);
  const isCompleted = paid >= total;

  return {
    paid,
    total,
    remaining,
    progressPct,
    isCompleted,
    amountPaid: paid * emiAmount,
    amountRemaining: remaining * emiAmount,
  };
};

/**
 * Summary counts ONLY active (unpaid) loans across all three KPIs.
 */
export const computeDebtSummary = (debts = []) => {
  const activeDebts = debts.filter((d) => {
    const paid = Number(d?.emisPaid) || 0;
    const total = Number(d?.totalEMIs) || 0;
    return total > 0 && paid < total;
  });

  const activePrincipal = activeDebts.reduce(
    (sum, d) => sum + (Number(d?.principalAmount) || 0),
    0
  );
  const totalMonthlyEMI = activeDebts.reduce(
    (sum, d) => sum + (Number(d?.emiAmount) || 0),
    0
  );
  const automatedCount = activeDebts.filter((d) => Boolean(d?.automateEMI)).length;

  return {
    activeCount: activeDebts.length,
    activePrincipal,
    totalMonthlyEMI,
    automatedCount,
  };
};
