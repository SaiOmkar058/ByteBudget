/**
 * Centralized currency formatting utility for ByteBudget backend.
 * Mirrors client/src/utils/currency.js supported currencies and locales.
 */

const DEFAULT_CURRENCY = 'INR';

const CURRENCY_CONFIG = {
  INR: { symbol: '₹', locale: 'en-IN', name: 'Indian Rupee' },
  USD: { symbol: '$', locale: 'en-US', name: 'US Dollar' },
  EUR: { symbol: '€', locale: 'de-DE', name: 'Euro' },
  GBP: { symbol: '£', locale: 'en-GB', name: 'British Pound' },
  CAD: { symbol: 'CA$', locale: 'en-CA', name: 'Canadian Dollar' },
  AUD: { symbol: 'AU$', locale: 'en-AU', name: 'Australian Dollar' },
  JPY: { symbol: '¥', locale: 'ja-JP', name: 'Japanese Yen' },
  AED: { symbol: 'AED', locale: 'en-AE', name: 'UAE Dirham' },
};

function resolveCurrency(currencyCode) {
  if (typeof currencyCode === 'string') {
    const normalized = currencyCode.trim().toUpperCase();
    if (CURRENCY_CONFIG[normalized]) {
      return normalized;
    }
  }
  return DEFAULT_CURRENCY;
}

function getCurrencyLocale(currencyCode = DEFAULT_CURRENCY) {
  return CURRENCY_CONFIG[resolveCurrency(currencyCode)].locale;
}

function getCurrencySymbol(currencyCode = DEFAULT_CURRENCY) {
  return CURRENCY_CONFIG[resolveCurrency(currencyCode)].symbol;
}

/**
 * Formats a numeric amount using the specified currency code.
 * - Preserves decimals when present (up to 2 decimal places) if options.decimals is omitted.
 * - Uses proper negative sign placement (-₹500) and multi-char code spacing (AED 5,000).
 */
function formatCurrency(amount, currencyCode = DEFAULT_CURRENCY, options = {}) {
  const raw = Number(amount);
  const num = Number.isFinite(raw) ? raw : 0;
  const code = resolveCurrency(currencyCode);
  const config = CURRENCY_CONFIG[code];
  const absNum = Math.abs(num);

  // Avoid "-₹0" for negative rounding edge cases (e.g. -0.001)
  const hasExplicitDecimals = options.decimals !== undefined && options.decimals !== null;
  const roundedCheck = hasExplicitDecimals
    ? Number(absNum.toFixed(options.decimals))
    : Number(absNum.toFixed(2));
  const isZero = roundedCheck === 0;
  const isWholeNumber = Number.isInteger(roundedCheck);

  const minDigits = hasExplicitDecimals
    ? options.decimals
    : isWholeNumber
      ? 0
      : 2;
  const maxDigits = hasExplicitDecimals
    ? options.decimals
    : isWholeNumber
      ? 0
      : 2;

  const formattedNumber = new Intl.NumberFormat(config.locale, {
    minimumFractionDigits: minDigits,
    maximumFractionDigits: maxDigits,
  }).format(isZero ? 0 : absNum);

  const needsSpace = /^[A-Z]{2,}$/.test(config.symbol);
  const sign = num < 0 && !isZero ? '-' : '';
  return `${sign}${config.symbol}${needsSpace ? ' ' : ''}${formattedNumber}`;
}

module.exports = {
  DEFAULT_CURRENCY,
  CURRENCY_CONFIG,
  resolveCurrency,
  getCurrencyLocale,
  getCurrencySymbol,
  formatCurrency,
};
