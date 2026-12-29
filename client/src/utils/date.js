import { CURRENCY_CONFIG } from './currency.js';

/**
 * Returns today's date in the user's local timezone as YYYY-MM-DD (avoids UTC midnight shifts).
 */
export const getLocalDateInputValue = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Extracts YYYY-MM-DD for an <input type="date"> value without shifting already-stored ISO dates.
 */
export const toDateInputValue = (value) => {
  if (!value) return getLocalDateInputValue();
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
    return value.slice(0, 10);
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? getLocalDateInputValue() : getLocalDateInputValue(d);
};

/**
 * Strictly parses a YYYY-MM-DD (or ISO prefix) date string into local midnight Date.
 * Returns null for invalid or rolled-over dates (e.g. 2026-02-29).
 */
export const parseLocalDate = (value) => {
  if (!value) return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      const year = Number(match[1]);
      const month = Number(match[2]);
      const day = Number(match[3]);
      if (month < 1 || month > 12 || day < 1 || day > 31) return null;
      const d = new Date(year, month - 1, day);
      if (
        d.getFullYear() !== year ||
        d.getMonth() !== month - 1 ||
        d.getDate() !== day
      ) {
        return null;
      }
      return d;
    }
  }
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
};

/**
 * Computes exact whole calendar days from referenceDate (local) to target value (local).
 * Uses UTC timestamps solely for DST-safe integer day subtraction after local extraction.
 */
export const getCalendarDaysUntil = (value, referenceDate = new Date()) => {
  const target = parseLocalDate(value);
  const ref = parseLocalDate(referenceDate);
  if (!target || !ref) return null;
  const targetUtc = Date.UTC(target.getFullYear(), target.getMonth(), target.getDate());
  const refUtc = Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate());
  return Math.round((targetUtc - refUtc) / 86400000);
};

/**
 * Formats a transaction date cleanly using the active currency's locale (safe on invalid dates).
 */
export const formatTransactionDate = (value, currencyCode = 'INR') => {
  const date = parseLocalDate(value);
  if (!date) return '—';
  const locale = CURRENCY_CONFIG[currencyCode]?.locale || 'en-IN';
  return date.toLocaleDateString(locale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
};
