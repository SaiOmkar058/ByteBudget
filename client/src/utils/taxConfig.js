/**
 * Indian Income Tax Configuration & Computation Utilities
 * Default Tax Year: FY 2026–27 (Tax Year 2026–27) — resident salaried individuals (< 60 yrs)
 *
 * Official starting references verified (Union Budget 2026 / Income-tax Act, 2025 / PIB):
 *  - Income Tax Department: https://www.incometax.gov.in/
 *  - Union Budget 2026 Memorandum: https://www.indiabudget.gov.in/doc/memo.pdf
 *  - Press Information Bureau (GoI): https://www.pib.gov.in/
 *
 * IMPORTANT: Tax-year-specific configuration is strictly separated in `TAX_YEAR_CONFIGS`
 * below from the pure computation functions. All monetary values are in Indian Rupees (INR).
 *
 * Scope / Assumptions (see disclaimer in UI):
 *  - Resident individual below 60 years with salary income only.
 *  - Special-rate income (STCG/LTCG/VDA), HRA, 80D, NPS 80CCD, professional tax,
 *    and statutory ₹10 rounding (Section 288B equivalent) are not modeled.
 */

export const DEFAULT_TAX_YEAR = '2026-27';

export const TAX_YEAR_CONFIGS = {
  '2026-27': {
    taxYear: '2026-27',
    label: 'Tax Year 2026–27 (FY 2026–27)',
    badge: 'FY 2026–27 / Tax Year 2026–27',
    healthEduCess: 0.04,
    newRegime: {
      key: 'new',
      label: 'New Tax Regime',
      subtitle: 'Default regime (Income-tax Act, 2025)',
      standardDeduction: 75000,
      maxSection80C: 0,
      rebateLimit: 1200000,
      rebateAmount: 60000,
      hasRebateMarginalRelief: true,
      slabs: [
        { upTo: 400000, rate: 0.0 },
        { upTo: 800000, rate: 0.05 },
        { upTo: 1200000, rate: 0.1 },
        { upTo: 1600000, rate: 0.15 },
        { upTo: 2000000, rate: 0.2 },
        { upTo: 2400000, rate: 0.25 },
        { upTo: Infinity, rate: 0.3 },
      ],
      // New regime surcharge is capped at 25% above ₹2 Cr.
      surchargeRates: [
        { aboveIncome: 20000000, rate: 0.25 },
        { aboveIncome: 10000000, rate: 0.15 },
        { aboveIncome: 5000000, rate: 0.1 },
      ],
    },
    oldRegime: {
      key: 'old',
      label: 'Old Tax Regime',
      subtitle: 'Optional regime (below 60 yrs, deductions allowed)',
      standardDeduction: 50000,
      maxSection80C: 150000,
      rebateLimit: 500000,
      rebateAmount: 12500,
      hasRebateMarginalRelief: false,
      slabs: [
        { upTo: 250000, rate: 0.0 },
        { upTo: 500000, rate: 0.05 },
        { upTo: 1000000, rate: 0.2 },
        { upTo: Infinity, rate: 0.3 },
      ],
      surchargeRates: [
        { aboveIncome: 50000000, rate: 0.37 },
        { aboveIncome: 20000000, rate: 0.25 },
        { aboveIncome: 10000000, rate: 0.15 },
        { aboveIncome: 5000000, rate: 0.1 },
      ],
    },
  },
};

// Backward-compatible named exports referencing the default tax year (FY 2026–27).
const ACTIVE_CONFIG = TAX_YEAR_CONFIGS[DEFAULT_TAX_YEAR];
export const NEW_REGIME = ACTIVE_CONFIG.newRegime;
export const OLD_REGIME = ACTIVE_CONFIG.oldRegime;
export const HEALTH_EDU_CESS = ACTIVE_CONFIG.healthEduCess;
export const SURCHARGE_RATES = OLD_REGIME.surchargeRates;

// ─────────────────────────────────────────────────────────────
// PURE COMPUTATION HELPERS
// ─────────────────────────────────────────────────────────────

const toSafeNonNegative = (value) => {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num;
};

/**
 * Clamp Section 80C deduction safely into [0, maxLimit].
 */
export function clampSection80C(value, maxLimit = OLD_REGIME.maxSection80C) {
  const safeMax = toSafeNonNegative(maxLimit);
  return Math.min(toSafeNonNegative(value), safeMax);
}

/**
 * Compute slab-wise tax breakdown and total slab tax.
 */
export function computeSlabBreakdown(taxableIncome, slabs) {
  const income = toSafeNonNegative(taxableIncome);
  let tax = 0;
  let previousLimit = 0;
  const rows = [];

  for (const slab of slabs) {
    const taxableInSlab =
      income > previousLimit ? Math.min(income, slab.upTo) - previousLimit : 0;
    const taxForSlab = taxableInSlab * slab.rate;
    tax += taxForSlab;
    rows.push({
      from: previousLimit,
      upTo: slab.upTo,
      rate: slab.rate,
      taxableInSlab,
      taxForSlab,
    });
    previousLimit = slab.upTo;
    if (slab.upTo === Infinity) break;
  }

  return { tax: Math.max(0, tax), rows };
}

/**
 * Compute slab-wise base income tax for a taxable income and slabs array.
 */
export function computeSlabTax(taxableIncome, slabs) {
  return computeSlabBreakdown(taxableIncome, slabs).tax;
}

/**
 * Compute rebate (Section 87A / equivalent) and rebate marginal relief (New Regime).
 */
export function computeRebateAndRelief(
  slabTax,
  taxableIncome,
  rebateLimit,
  rebateAmount,
  hasRebateMarginalRelief = false
) {
  const baseTax = toSafeNonNegative(slabTax);
  const income = toSafeNonNegative(taxableIncome);

  if (baseTax === 0) {
    return { taxAfterRebate: 0, rebateApplied: 0, marginalRelief: 0 };
  }

  if (income <= rebateLimit) {
    const rebateApplied = Math.min(baseTax, rebateAmount);
    return {
      taxAfterRebate: Math.max(0, baseTax - rebateApplied),
      rebateApplied,
      marginalRelief: 0,
    };
  }

  // New Regime marginal relief: tax payable just above ₹12,00,000 cannot exceed
  // the income earned in excess of ₹12,00,000.
  if (hasRebateMarginalRelief) {
    const excessIncome = income - rebateLimit;
    if (baseTax > excessIncome) {
      const marginalRelief = baseTax - excessIncome;
      return {
        taxAfterRebate: Math.max(0, excessIncome),
        rebateApplied: 0,
        marginalRelief,
      };
    }
  }

  return { taxAfterRebate: baseTax, rebateApplied: 0, marginalRelief: 0 };
}

/**
 * Backward-compatible numeric rebate helper.
 */
export function applyRebate(
  tax,
  grossTaxableIncome,
  rebateLimit,
  rebateAmount,
  hasRebateMarginalRelief = false
) {
  return computeRebateAndRelief(
    tax,
    grossTaxableIncome,
    rebateLimit,
    rebateAmount,
    hasRebateMarginalRelief
  ).taxAfterRebate;
}

/**
 * Compute surcharge and surcharge marginal relief across high-income thresholds.
 * Expects `surchargeRates` sorted descending by `aboveIncome`.
 */
export function computeSurchargeWithRelief(
  taxAfterRebate,
  taxableIncome,
  slabs,
  surchargeRates = []
) {
  const baseTax = toSafeNonNegative(taxAfterRebate);
  const income = toSafeNonNegative(taxableIncome);
  if (baseTax === 0 || !Array.isArray(surchargeRates) || surchargeRates.length === 0) {
    return {
      surchargeRate: 0,
      rawSurcharge: 0,
      surchargeMarginalRelief: 0,
      netSurcharge: 0,
    };
  }

  const descending = [...surchargeRates].sort((a, b) => b.aboveIncome - a.aboveIncome);
  const matchedIdx = descending.findIndex((tier) => income > tier.aboveIncome);

  if (matchedIdx === -1) {
    return {
      surchargeRate: 0,
      rawSurcharge: 0,
      surchargeMarginalRelief: 0,
      netSurcharge: 0,
    };
  }

  const activeTier = descending[matchedIdx];
  const prevRate = matchedIdx + 1 < descending.length ? descending[matchedIdx + 1].rate : 0;
  const rawSurcharge = baseTax * activeTier.rate;

  const baseTaxAtThreshold = computeSlabTax(activeTier.aboveIncome, slabs);
  const maxTaxWithSurcharge =
    baseTaxAtThreshold * (1 + prevRate) + (income - activeTier.aboveIncome);

  const totalWithRawSurcharge = baseTax + rawSurcharge;
  const surchargeMarginalRelief =
    totalWithRawSurcharge > maxTaxWithSurcharge
      ? Math.min(rawSurcharge, totalWithRawSurcharge - maxTaxWithSurcharge)
      : 0;

  return {
    surchargeRate: activeTier.rate,
    rawSurcharge,
    surchargeMarginalRelief,
    netSurcharge: Math.max(0, rawSurcharge - surchargeMarginalRelief),
  };
}

/**
 * Apply Health & Education Cess safely (never negative).
 */
export function applyCess(tax, cessRate = HEALTH_EDU_CESS) {
  const safeTax = toSafeNonNegative(tax);
  return safeTax * (1 + toSafeNonNegative(cessRate));
}

/**
 * Full tax computation for a single regime.
 */
export function calculateRegimeTax(
  grossSalaryInput,
  regime,
  section80CInput = 0,
  cessRate = HEALTH_EDU_CESS
) {
  const grossSalary = toSafeNonNegative(grossSalaryInput);
  const raw80C = toSafeNonNegative(section80CInput);
  const is80CAllowed = regime.maxSection80C > 0;
  const section80CApplied = is80CAllowed ? clampSection80C(raw80C, regime.maxSection80C) : 0;
  const section80CWasCapped = is80CAllowed && raw80C > regime.maxSection80C;

  const standardDeduction = grossSalary > 0 ? Math.min(grossSalary, regime.standardDeduction) : 0;
  const totalDeductions = standardDeduction + section80CApplied;
  const taxableIncome = Math.max(0, grossSalary - totalDeductions);

  const { tax: slabTax, rows: slabRows } = computeSlabBreakdown(taxableIncome, regime.slabs);
  const { taxAfterRebate, rebateApplied, marginalRelief } = computeRebateAndRelief(
    slabTax,
    taxableIncome,
    regime.rebateLimit,
    regime.rebateAmount,
    Boolean(regime.hasRebateMarginalRelief)
  );

  const {
    surchargeRate,
    rawSurcharge,
    surchargeMarginalRelief,
    netSurcharge,
  } = computeSurchargeWithRelief(
    taxAfterRebate,
    taxableIncome,
    regime.slabs,
    regime.surchargeRates
  );

  const taxBeforeCess = Math.max(0, taxAfterRebate + netSurcharge);
  const cessAmount = taxBeforeCess * toSafeNonNegative(cessRate);
  const totalTaxExact = taxBeforeCess + cessAmount;
  const totalTax = Math.round(totalTaxExact);
  const takeHome = Math.max(0, Math.round(grossSalary) - totalTax);
  const monthlyTakeHome = Math.round(takeHome / 12);
  const effectiveTaxRate = grossSalary > 0 ? (totalTaxExact / grossSalary) * 100 : 0;

  return {
    regimeKey: regime.key,
    label: regime.label,
    subtitle: regime.subtitle,
    grossSalary,
    standardDeduction,
    section80CClaimed: raw80C,
    section80CApplied,
    section80CWasCapped,
    maxSection80C: regime.maxSection80C,
    totalDeductions,
    taxableIncome,
    slabTax,
    slabRows,
    rebateLimit: regime.rebateLimit,
    rebateApplied,
    marginalRelief,
    taxAfterRebate,
    surchargeRate,
    rawSurcharge,
    surchargeMarginalRelief,
    netSurcharge,
    taxBeforeCess,
    cessRate,
    cessAmount,
    totalTaxExact,
    totalTax,
    effectiveTaxRate,
    takeHome,
    monthlyTakeHome,
  };
}

/**
 * Compare New vs Old Tax Regime for a given Tax Year configuration.
 */
export function compareTaxRegimes(
  grossSalaryInput,
  section80CInput = 0,
  taxYear = DEFAULT_TAX_YEAR
) {
  const config = TAX_YEAR_CONFIGS[taxYear] || TAX_YEAR_CONFIGS[DEFAULT_TAX_YEAR];
  const newRegime = calculateRegimeTax(
    grossSalaryInput,
    config.newRegime,
    section80CInput,
    config.healthEduCess
  );
  const oldRegime = calculateRegimeTax(
    grossSalaryInput,
    config.oldRegime,
    section80CInput,
    config.healthEduCess
  );

  const diff = oldRegime.totalTax - newRegime.totalTax;
  const recommended = diff > 0 ? 'new' : diff < 0 ? 'old' : 'equal';

  return {
    taxYear: config.taxYear,
    taxYearLabel: config.label,
    gross: newRegime.grossSalary,
    section80CInput: toSafeNonNegative(section80CInput),
    newRegime,
    oldRegime,
    recommended,
    diff,
    taxSavings: Math.abs(diff),
  };
}
