/**
 * Centralized timezone, strict date validation, and range utilities for ByteBudget backend.
 *
 * Defaults to Asia/Kolkata (IST) when no user-specific timezone is configured.
 */

const DEFAULT_TIMEZONE = 'Asia/Kolkata';
const MAX_REPORT_RANGE_DAYS = 366;
const MIN_REPORT_YEAR = 1970;
const MAX_REPORT_YEAR = 2100;
const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const VALID_TIMEZONE_CACHE = new Map();

/**
 * Checks whether an IANA timezone string is valid in this Node runtime.
 */
function isValidTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  const trimmed = timeZone.trim();
  if (!trimmed) return false;
  if (VALID_TIMEZONE_CACHE.has(trimmed)) {
    return VALID_TIMEZONE_CACHE.get(trimmed);
  }
  let valid = false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: trimmed });
    valid = true;
  } catch {
    valid = false;
  }
  VALID_TIMEZONE_CACHE.set(trimmed, valid);
  return valid;
}

/**
 * Resolves the effective timezone for a user without requiring a schema field.
 * Falls back to DEFAULT_TIMEZONE (Asia/Kolkata).
 */
function resolveTimeZone(user = null) {
  const candidate = user?.preferences?.timezone || user?.timezone || '';
  return isValidTimeZone(candidate) ? candidate.trim() : DEFAULT_TIMEZONE;
}

/**
 * Formats a Date / ISO string into a calendar date string in the target timezone.
 */
function formatDisplayDate(value, options = {}) {
  if (!value) return '—';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '—';

  const locale = options.locale || 'en-IN';
  const timeZone = isValidTimeZone(options.timeZone) ? options.timeZone.trim() : DEFAULT_TIMEZONE;
  const includeYear = options.includeYear !== false;

  const formatOptions = {
    timeZone,
    day: '2-digit',
    month: 'short',
    ...(includeYear && { year: 'numeric' }),
  };

  return new Intl.DateTimeFormat(locale, formatOptions).format(date);
}

/**
 * Returns local calendar date parts ({ year, month, day }) for a timestamp
 * in the specified timezone. Month is 1-indexed (1–12).
 */
function getZonedDateParts(value = new Date(), timeZone = DEFAULT_TIMEZONE) {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const map = {};
  for (const part of parts) {
    if (part.type === 'year' || part.type === 'month' || part.type === 'day') {
      map[part.type] = Number(part.value);
    }
  }

  if (!map.year || !map.month || !map.day) return null;
  return { year: map.year, month: map.month, day: map.day };
}

function getDaysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/**
 * Strictly parses DD-MM-YYYY without allowing calendar rollover (e.g. 29-02-2025).
 */
function parseDayMonthYear(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  const match = trimmed.match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!match) return null;

  const day = Number(match[1]);
  const month = Number(match[2]);
  const year = Number(match[3]);

  if (year < MIN_REPORT_YEAR || year > MAX_REPORT_YEAR) return null;
  if (month < 1 || month > 12) return null;
  const maxDay = getDaysInMonth(year, month);
  if (day < 1 || day > maxDay) return null;

  return { year, month, day };
}

/**
 * Strictly parses MM-YYYY (month 01–12, year MIN_REPORT_YEAR..MAX_REPORT_YEAR).
 */
function parseMonthYear(input) {
  if (typeof input !== 'string') return null;
  const trimmed = input.trim();
  const match = trimmed.match(/^(\d{2})-(\d{4})$/);
  if (!match) return null;

  const month = Number(match[1]);
  const year = Number(match[2]);

  if (year < MIN_REPORT_YEAR || year > MAX_REPORT_YEAR) return null;
  if (month < 1 || month > 12) return null;

  return { year, month };
}

function formatDatePartsDMY(parts) {
  return `${String(parts.day).padStart(2, '0')}-${String(parts.month).padStart(2, '0')}-${parts.year}`;
}

function formatDatePartsLabel(parts) {
  return `${String(parts.day).padStart(2, '0')} ${MONTH_NAMES_SHORT[parts.month - 1]} ${parts.year}`;
}

function formatMonthPartsLabel(parts) {
  return `${MONTH_NAMES_SHORT[parts.month - 1]} ${parts.year}`;
}

function compareDateParts(a, b) {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  if (a.day !== b.day) return a.day < b.day ? -1 : 1;
  return 0;
}

function compareMonthParts(a, b) {
  if (a.year !== b.year) return a.year < b.year ? -1 : 1;
  if (a.month !== b.month) return a.month < b.month ? -1 : 1;
  return 0;
}

function shiftDateParts(parts, deltaDays) {
  const shifted = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + deltaDays));
  return {
    year: shifted.getUTCFullYear(),
    month: shifted.getUTCMonth() + 1,
    day: shifted.getUTCDate(),
  };
}

function diffCalendarDaysInclusive(startParts, endParts) {
  const startUtc = Date.UTC(startParts.year, startParts.month - 1, startParts.day);
  const endUtc = Date.UTC(endParts.year, endParts.month - 1, endParts.day);
  return Math.round((endUtc - startUtc) / 86400000) + 1;
}

/**
 * Returns timezone offset in milliseconds (local - UTC) at the given instant.
 * Uses hourCycle 'h23' so midnight is always 00 (never 24).
 */
function getTimeZoneOffsetMs(date, timeZone = DEFAULT_TIMEZONE) {
  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIMEZONE;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date);

  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  const localAsUtc = Date.UTC(
    map.year,
    map.month - 1,
    map.day,
    map.hour,
    map.minute,
    map.second,
    date.getUTCMilliseconds()
  );
  return localAsUtc - date.getTime();
}

/**
 * Converts a local calendar midnight (00:00:00.000 in timeZone) to a UTC Date.
 */
function zonedMidnightToUtc(parts, timeZone = DEFAULT_TIMEZONE) {
  const tz = isValidTimeZone(timeZone) ? timeZone.trim() : DEFAULT_TIMEZONE;
  const guessMs = Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0);
  const offset1 = getTimeZoneOffsetMs(new Date(guessMs), tz);
  const refinedMs = guessMs - offset1;
  const offset2 = getTimeZoneOffsetMs(new Date(refinedMs), tz);
  return new Date(guessMs - offset2);
}

/**
 * Returns inclusive UTC [startUtc, endUtc] covering local 00:00:00.000 on startParts
 * through 23:59:59.999 on endParts in the target timezone.
 */
function getUtcRangeForZonedDates(startParts, endParts, timeZone = DEFAULT_TIMEZONE) {
  const startUtc = zonedMidnightToUtc(startParts, timeZone);
  const nextDayParts = shiftDateParts(endParts, 1);
  const endUtc = new Date(zonedMidnightToUtc(nextDayParts, timeZone).getTime() - 1);
  return { startUtc, endUtc };
}

function buildResolvedRange(startParts, endParts, timeZone, label) {
  const { startUtc, endUtc } = getUtcRangeForZonedDates(startParts, endParts, timeZone);
  return {
    ok: true,
    startUtc,
    endUtc,
    startParts,
    endParts,
    label,
    dayCount: diffCalendarDaysInclusive(startParts, endParts),
    timeZone,
  };
}

function resolveTodayRange(user = null, now = new Date()) {
  const timeZone = resolveTimeZone(user);
  const today = getZonedDateParts(now, timeZone);
  return buildResolvedRange(today, today, timeZone, `Today (${formatDatePartsLabel(today)})`);
}

function resolveYesterdayRange(user = null, now = new Date()) {
  const timeZone = resolveTimeZone(user);
  const today = getZonedDateParts(now, timeZone);
  const yesterday = shiftDateParts(today, -1);
  return buildResolvedRange(
    yesterday,
    yesterday,
    timeZone,
    `Yesterday (${formatDatePartsLabel(yesterday)})`
  );
}

function resolveSingleDateRange(rawDate, user = null, now = new Date()) {
  const timeZone = resolveTimeZone(user);
  const parsed = parseDayMonthYear(rawDate);
  if (!parsed) {
    return {
      ok: false,
      error: 'Please provide a valid date in <code>DD-MM-YYYY</code> format (e.g. <code>/date 15-12-2026</code>).',
    };
  }

  const today = getZonedDateParts(now, timeZone);
  if (compareDateParts(parsed, today) > 0) {
    return {
      ok: false,
      error: `Cannot generate a daily report for a future date. Today is <b>${formatDatePartsDMY(today)}</b> (${timeZone}).`,
    };
  }

  return buildResolvedRange(parsed, parsed, timeZone, formatDatePartsLabel(parsed));
}

function resolveCustomDateRange(rawStart, rawEnd, user = null, now = new Date()) {
  const timeZone = resolveTimeZone(user);
  const startParts = parseDayMonthYear(rawStart);
  const endParts = parseDayMonthYear(rawEnd);

  if (!startParts || !endParts) {
    return {
      ok: false,
      error:
        'Please provide valid start and end dates in <code>DD-MM-YYYY</code> format.\n' +
        'Example: <code>/report 01-12-2026 30-12-2026</code>',
    };
  }

  if (compareDateParts(startParts, endParts) > 0) {
    return {
      ok: false,
      error:
        `Start date (<b>${formatDatePartsDMY(startParts)}</b>) cannot be after end date ` +
        `(<b>${formatDatePartsDMY(endParts)}</b>).`,
    };
  }

  const today = getZonedDateParts(now, timeZone);
  if (compareDateParts(startParts, today) > 0 || compareDateParts(endParts, today) > 0) {
    return {
      ok: false,
      error: `Report dates cannot be in the future. The latest allowed date is <b>${formatDatePartsDMY(today)}</b> (${timeZone}).`,
    };
  }

  const dayCount = diffCalendarDaysInclusive(startParts, endParts);
  if (dayCount > MAX_REPORT_RANGE_DAYS) {
    return {
      ok: false,
      error: `Date range is too large (${dayCount} days). Please select a range of <b>${MAX_REPORT_RANGE_DAYS} days</b> or fewer.`,
    };
  }

  const label =
    compareDateParts(startParts, endParts) === 0
      ? formatDatePartsLabel(startParts)
      : `${formatDatePartsLabel(startParts)} – ${formatDatePartsLabel(endParts)}`;

  return buildResolvedRange(startParts, endParts, timeZone, label);
}

function resolveMonthRange(rawMonthYear = '', user = null, now = new Date()) {
  const timeZone = resolveTimeZone(user);
  const today = getZonedDateParts(now, timeZone);
  const currentMonth = { year: today.year, month: today.month };

  let target = currentMonth;
  const trimmed = typeof rawMonthYear === 'string' ? rawMonthYear.trim() : '';
  if (trimmed) {
    const parsed = parseMonthYear(trimmed);
    if (!parsed) {
      return {
        ok: false,
        error: 'Please provide a valid month in <code>MM-YYYY</code> format (e.g. <code>/month 12-2026</code>).',
      };
    }
    if (compareMonthParts(parsed, currentMonth) > 0) {
      return {
        ok: false,
        error: `Cannot generate a report for a future month. The current month is <b>${String(currentMonth.month).padStart(2, '0')}-${currentMonth.year}</b> (${timeZone}).`,
      };
    }
    target = parsed;
  }

  const lastDay = getDaysInMonth(target.year, target.month);
  const startParts = { year: target.year, month: target.month, day: 1 };
  const endParts = { year: target.year, month: target.month, day: lastDay };

  return buildResolvedRange(startParts, endParts, timeZone, formatMonthPartsLabel(target));
}

function resolvePreviousMonthRange(user = null, now = new Date()) {
  const timeZone = resolveTimeZone(user);
  const today = getZonedDateParts(now, timeZone);
  const prevYear = today.month === 1 ? today.year - 1 : today.year;
  const prevMonth = today.month === 1 ? 12 : today.month - 1;
  const mmYyyy = `${String(prevMonth).padStart(2, '0')}-${prevYear}`;
  return resolveMonthRange(mmYyyy, user, now);
}

module.exports = {
  DEFAULT_TIMEZONE,
  MAX_REPORT_RANGE_DAYS,
  MIN_REPORT_YEAR,
  MAX_REPORT_YEAR,
  isValidTimeZone,
  resolveTimeZone,
  formatDisplayDate,
  getZonedDateParts,
  getDaysInMonth,
  parseDayMonthYear,
  parseMonthYear,
  formatDatePartsDMY,
  formatDatePartsLabel,
  formatMonthPartsLabel,
  compareDateParts,
  compareMonthParts,
  shiftDateParts,
  diffCalendarDaysInclusive,
  getTimeZoneOffsetMs,
  zonedMidnightToUtc,
  getUtcRangeForZonedDates,
  resolveTodayRange,
  resolveYesterdayRange,
  resolveSingleDateRange,
  resolveCustomDateRange,
  resolveMonthRange,
  resolvePreviousMonthRange,
};
