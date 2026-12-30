/**
 * Natural language transaction parser for ByteBudget Telegram Bot.
 *
 * Extracts:
 * - Transaction type (expense / income; investments stored as expense + Savings/Investment)
 * - Amount (Indian & Western commas, decimals, currency markers; avoids quantities/dates/ranges)
 * - Date (today, yesterday, explicit DD-MM-YYYY / DD/MM/YYYY / YYYY-MM-DD / "15 Dec")
 * - Category & subcategory (strict cached word-boundary matching aligned with server/utils/categories.js)
 * - Budget category (Need / Want / Savings/Investment)
 * - Cleaned description preserving meaningful merchant names, initials, and terms
 *
 * Returns structured clarification prompts when messages are ambiguous or missing
 * essential details rather than silently saving under Other / Want.
 */

const { getDefaultBudgetCategory } = require('../utils/categories');
const {
  resolveTimeZone,
  getZonedDateParts,
  shiftDateParts,
  getDaysInMonth,
  compareDateParts,
  parseDayMonthYear,
  formatDatePartsDMY,
  formatDatePartsLabel,
  MIN_REPORT_YEAR,
  MAX_REPORT_YEAR,
} = require('../utils/dateUtils');

const MONTH_NAME_MAP = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

const MONTH_PATTERN =
  'january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec';

// Keyword mappings for expense categories and subcategories (word-boundary matched)
const EXPENSE_RULES = [
  {
    category: 'Investments',
    budgetCategory: 'Savings/Investment',
    subcategories: [
      { name: 'Mutual Fund SIP', keywords: ['sip', 'mutual fund', 'mutual funds', 'mf'] },
      { name: 'Stocks', keywords: ['stock', 'stocks', 'share', 'shares', 'equity'] },
      { name: 'ETFs', keywords: ['etf', 'etfs'] },
      { name: 'Fixed Deposit (FD)', keywords: ['fixed deposit', 'fd'] },
      { name: 'Recurring Deposit (RD)', keywords: ['recurring deposit', 'rd'] },
      { name: 'PPF', keywords: ['ppf', 'public provident fund'] },
      { name: 'NPS', keywords: ['nps', 'national pension'] },
      { name: 'Gold', keywords: ['gold', 'sovereign gold'] },
      { name: 'Other Investments', keywords: ['invest', 'invested', 'investing', 'investment', 'investments', 'crypto', 'bitcoin'] },
    ],
  },
  {
    category: 'Food & Dining',
    budgetCategory: 'Need',
    subcategories: [
      { name: 'Food Delivery', keywords: ['swiggy', 'zomato', 'food delivery', 'takeaway'] },
      { name: 'Snacks', keywords: ['snack', 'snacks', 'tea', 'chai', 'coffee', 'coffees', 'samosa', 'samosas', 'biscuit', 'cappuccino', 'sandwich', 'pastry'] },
      { name: 'Restaurants', keywords: ['lunch', 'dinner', 'breakfast', 'restaurant', 'cafe', 'dining', 'pizza', 'burger', 'burgers', 'biryani', 'meal', 'meals', 'food', 'eat', 'brunch', "mcdonald's", 'mcdonalds', 'kfc', 'dominos'] },
    ],
  },
  {
    category: 'Groceries',
    budgetCategory: 'Need',
    keywords: ['grocery', 'groceries', 'vegetables', 'veggies', 'fruits', 'milk', 'supermarket', 'dmart', 'blinkit', 'zepto', 'instamart', 'bigbasket', 'ration', 'kirana'],
    subcategories: [],
  },
  {
    category: 'Transport',
    budgetCategory: 'Need',
    subcategories: [
      { name: 'Fuel', keywords: ['petrol', 'diesel', 'fuel', 'cng'] },
      { name: 'Cab', keywords: ['cab', 'uber', 'ola', 'taxi', 'auto', 'rickshaw', 'rapido'] },
      { name: 'Public Transport', keywords: ['bus', 'train', 'metro', 'subway', 'ticket', 'rail'] },
      { name: 'Vehicle Maintenance', keywords: ['car service', 'bike service', 'puncture', 'mechanic', 'car wash', 'vehicle service', 'parking', 'toll'] },
    ],
  },
  {
    category: 'Bills & Utilities',
    budgetCategory: 'Need',
    subcategories: [
      { name: 'Electricity', keywords: ['electricity', 'current bill', 'power bill', 'eb bill', 'electric bill'] },
      { name: 'Water', keywords: ['water bill', 'water'] },
      { name: 'Internet', keywords: ['internet', 'wifi', 'wi-fi', 'broadband', 'fiber'] },
      { name: 'Mobile Recharge', keywords: ['recharge', 'mobile bill', 'phone bill', 'airtel', 'jio', 'vi'] },
    ],
  },
  {
    category: 'Housing & Rent',
    budgetCategory: 'Need',
    subcategories: [
      { name: 'Rent', keywords: ['rent', 'house rent', 'flat rent', 'room rent'] },
      { name: 'Maintenance', keywords: ['society maintenance', 'flat maintenance', 'building maintenance'] },
      { name: 'Hostel', keywords: ['hostel', 'pg', 'paying guest'] },
    ],
  },
  {
    category: 'Healthcare',
    budgetCategory: 'Need',
    subcategories: [
      { name: 'Medicines', keywords: ['medicine', 'medicines', 'pharmacy', 'medical', 'tablets', 'pills', 'apollo', 'pharmeasy'] },
      { name: 'Doctor Consultation', keywords: ['doctor', 'dr', 'consultation', 'clinic', 'dentist', 'physician', 'hospital', 'treatment'] },
      { name: 'Medical Tests', keywords: ['blood test', 'lab test', 'scan', 'mri', 'x-ray', 'xray', 'checkup'] },
    ],
  },
  {
    category: 'Shopping',
    budgetCategory: 'Want',
    subcategories: [
      { name: 'Clothing', keywords: ['clothes', 'clothing', 'shirt', 'shirts', 'pants', 'tshirt', 't-shirt', 'jeans', 'dress', 'saree', 'jacket'] },
      { name: 'Footwear', keywords: ['shoes', 'footwear', 'sneakers', 'sandals', 'slippers'] },
      { name: 'Electronics', keywords: ['electronics', 'gadget', 'laptop', 'mobile phone', 'earphones', 'headphones', 'charger', 'keyboard', 'mouse'] },
      { name: 'Accessories', keywords: ['watch', 'bag', 'sunglasses', 'wallet', 'belt'] },
    ],
    keywords: ['shopping', 'amazon', 'flipkart', 'myntra'],
  },
  {
    category: 'Subscriptions',
    budgetCategory: 'Want',
    subcategories: [
      { name: 'Streaming', keywords: ['netflix', 'prime video', 'amazon prime', 'disney', 'hotstar', 'hulu', 'ott'] },
      { name: 'Music', keywords: ['spotify', 'apple music', 'youtube music', 'gaana'] },
      { name: 'Software', keywords: ['chatgpt', 'github', 'adobe', 'icloud', 'notion', 'google one', 'dropbox', 'subscription'] },
    ],
  },
  {
    category: 'Entertainment',
    budgetCategory: 'Want',
    keywords: ['movie', 'movies', 'cinema', 'theatre', 'concert', 'gaming', 'game', 'board game', 'party', 'outing', 'birthday'],
    subcategories: [],
  },
  {
    category: 'Education',
    budgetCategory: 'Need',
    keywords: ['tuition', 'school fee', 'college fee', 'course', 'books', 'book', 'exam fee', 'education', 'udemy', 'coursera'],
    subcategories: [],
  },
  {
    category: 'Personal Care',
    budgetCategory: 'Want',
    keywords: ['haircut', 'salon', 'spa', 'massage', 'facial', 'shaving', 'grooming', 'makeup', 'skincare', 'gym'],
    subcategories: [],
  },
  {
    category: 'Travel',
    budgetCategory: 'Want',
    keywords: ['flight', 'hotel', 'resort', 'vacation', 'trip', 'holiday', 'airbnb', 'tour'],
    subcategories: [],
  },
  {
    category: 'Family & Personal',
    budgetCategory: 'Need',
    keywords: ['family', 'parents', 'mom', 'dad', 'sibling', 'kids', 'baby', 'wife', 'husband'],
    subcategories: [],
  },
  {
    category: 'Insurance',
    budgetCategory: 'Need',
    keywords: ['insurance', 'lic', 'premium', 'health insurance', 'term insurance', 'car insurance', 'bike insurance'],
    subcategories: [],
  },
  {
    category: 'Loan & EMI',
    budgetCategory: 'Need',
    keywords: ['emi', 'loan', 'car loan', 'home loan', 'personal loan', 'education loan', 'credit card bill', 'credit card'],
    subcategories: [],
  },
  {
    category: 'Taxes & Fees',
    budgetCategory: 'Need',
    keywords: ['tax', 'taxes', 'gst', 'income tax', 'property tax', 'fine', 'penalty', 'challan'],
    subcategories: [],
  },
  {
    category: 'Other',
    budgetCategory: 'Want',
    keywords: ['misc', 'miscellaneous', 'other'],
    subcategories: [],
  },
];

// Keyword mappings for income categories (specific phrases checked first)
const INCOME_RULES = [
  {
    category: 'Investment Returns',
    keywords: [
      'investment return',
      'investment returns',
      'mutual fund return',
      'mutual fund returns',
      'mf return',
      'stock profit',
      'stock profits',
      'trading profit',
      'capital gain',
      'capital gains',
    ],
    subcategories: [
      { name: 'Mutual Fund Returns', keywords: ['mutual fund return', 'mutual fund returns', 'mf return'] },
      { name: 'Stock Profits', keywords: ['stock profit', 'stock profits', 'trading profit', 'capital gain', 'capital gains'] },
    ],
  },
  {
    category: 'Interest Income',
    keywords: ['fd interest', 'bank interest', 'savings interest', 'rd interest', 'interest income', 'interest received', 'interest'],
    subcategories: [],
  },
  {
    category: 'Dividends',
    keywords: ['dividend', 'dividends'],
    subcategories: [],
  },
  {
    category: 'Rental Income',
    keywords: ['rental income', 'rent received', 'tenant rent', 'rent'],
    subcategories: [],
  },
  {
    category: 'Salary',
    keywords: ['salary', 'paycheck', 'wages', 'monthly salary', 'stipend'],
    subcategories: [],
  },
  {
    category: 'Freelance',
    keywords: ['freelance', 'freelancing', 'upwork', 'fiverr', 'client work', 'gig', 'consulting'],
    subcategories: [],
  },
  {
    category: 'Business',
    keywords: ['business', 'sales', 'revenue', 'shop revenue'],
    subcategories: [],
  },
  {
    category: 'Bonus',
    keywords: ['bonus', 'incentive', 'diwali bonus', 'appraisal bonus'],
    subcategories: [],
  },
  {
    category: 'Pocket Money / Allowance',
    keywords: ['pocket money', 'allowance', 'pocket allowance'],
    subcategories: [],
  },
  {
    category: 'Gift',
    keywords: ['gift', 'cash gift'],
    subcategories: [],
  },
  {
    category: 'Refund / Cashback',
    keywords: ['cashback', 'refund', 'cash back', 'gpay reward', 'paytm cashback'],
    subcategories: [],
  },
  {
    category: 'Reimbursement',
    keywords: ['reimbursement', 'reimbursed', 'expense claim'],
    subcategories: [],
  },
  {
    category: 'Other',
    keywords: ['income', 'credited'],
    subcategories: [],
  },
];

// Cached strict word-boundary regexes (safe for hyphens, apostrophes, and multi-word phrases)
const KEYWORD_REGEX_CACHE = new Map();

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function getBoundaryRegex(keyword) {
  const key = keyword.toLowerCase();
  let regex = KEYWORD_REGEX_CACHE.get(key);
  if (!regex) {
    regex = new RegExp(`(?<![a-z0-9])${escapeRegex(key)}(?![a-z0-9])`, 'i');
    KEYWORD_REGEX_CACHE.set(key, regex);
  }
  return regex;
}

function matchesKeyword(lowerText, keyword) {
  return getBoundaryRegex(keyword).test(lowerText);
}

function matchAnyKeyword(text, keywords) {
  if (!keywords || keywords.length === 0) return null;
  for (const kw of keywords) {
    if (matchesKeyword(text, kw)) return kw;
  }
  return null;
}

const EXPENSE_VERB_REGEX = /\b(spent|spend|paid|pay|bought|purchase|purchased|ordered|recharged)\b/i;
const EXPENSE_NOUN_REGEX = /\b(bill|cost|fee|charge|expense|credit card)\b/i;
const INCOME_VERB_REGEX = /\b(received|receive|got|earned|earn|credited|credit(?!\s+card\b))\b/i;
const INCOME_RETURN_PHRASE_REGEX =
  /\b(investment returns?|mutual fund returns?|mf returns?|stock profits?|trading profits?|capital gains?|fd interest|rd interest|bank interest|savings interest|interest income|interest received|dividends?|rental income|rent received|tenant rent)\b/i;
const INCOME_NOUN_REGEX =
  /\b(income|salary|paycheck|wages|stipend|cashback|cash back|refund|reimbursement|reimbursed|freelance|freelancing|bonus|allowance|pocket money)\b/i;
const INVESTMENT_ACTION_REGEX = /\b(invested|invest|investing|investment|investments)\b/i;
const INVESTMENT_LIQUIDATION_REGEX =
  /\b(sold|sell|selling|withdrew|withdraw|withdrawal|redeemed|redeem|redemption|matured|mature|maturity|cashed out)\b/i;
const INVESTMENT_INSTRUMENT_REGEX =
  /\b(sip|mutual funds?|mf|stocks?|shares?|equity|etfs?|fixed deposit|fd|recurring deposit|rd|ppf|nps|sovereign gold|gold|crypto|bitcoin)\b/i;

/**
 * Extracts a date expression (today, yesterday, DD-MM-YYYY, DD/MM/YYYY, YYYY-MM-DD,
 * "15 Dec", "15th December 2026", "Dec 15, 2026") and strips it from the text so
 * date numbers are never mistaken for transaction amounts.
 */
function extractDate(text, options = {}) {
  const timeZone = resolveTimeZone(options.user || null);
  const now = options.now instanceof Date ? options.now : new Date();
  const todayParts = getZonedDateParts(now, timeZone);

  const finalizeParts = (parts, matchedRaw, isRelativeToday = false) => {
    if (!parts) {
      return {
        ok: false,
        error: 'The date in your message is invalid. Please use a valid date like 15-12-2026 or yesterday.',
        textWithoutDate: text,
      };
    }
    if (compareDateParts(parts, todayParts) > 0) {
      return {
        ok: false,
        error: `Transactions cannot be logged for a future date. Today is ${formatDatePartsDMY(todayParts)} (${timeZone}).`,
        textWithoutDate: text,
      };
    }

    const stripped = text.replace(matchedRaw, ' ').replace(/\s+/g, ' ').trim();
    const storedDate = isRelativeToday
      ? now
      : new Date(Date.UTC(parts.year, parts.month - 1, parts.day, 0, 0, 0, 0));

    return {
      ok: true,
      hasExplicitDate: true,
      isToday: isRelativeToday || compareDateParts(parts, todayParts) === 0,
      dateParts: parts,
      dateKey: `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`,
      dateLabel: formatDatePartsLabel(parts),
      date: storedDate,
      textWithoutDate: stripped,
    };
  };

  // 1. YYYY-MM-DD (optional leading "on ")
  const isoMatch = text.match(/(?:\bon\s+)?\b(\d{4})-(\d{2})-(\d{2})\b/i);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    const dmy = `${String(day).padStart(2, '0')}-${String(month).padStart(2, '0')}-${year}`;
    return finalizeParts(parseDayMonthYear(dmy), isoMatch[0]);
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY (optional leading "on ")
  const dmyMatch = text.match(/(?:\bon\s+)?\b(\d{2})[-/](\d{2})[-/](\d{4})\b/i);
  if (dmyMatch) {
    const normalized = `${dmyMatch[1]}-${dmyMatch[2]}-${dmyMatch[3]}`;
    return finalizeParts(parseDayMonthYear(normalized), dmyMatch[0]);
  }

  // 3. "15 Dec" / "15th December 2026"
  const dayMonthRegex = new RegExp(
    `(?:\\bon\\s+)?\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(${MONTH_PATTERN})(?:,?\\s+(\\d{4}))?\\b`,
    'i'
  );
  const dayMonthMatch = text.match(dayMonthRegex);
  if (dayMonthMatch) {
    const day = Number(dayMonthMatch[1]);
    const month = MONTH_NAME_MAP[dayMonthMatch[2].toLowerCase()];
    const year = dayMonthMatch[3] ? Number(dayMonthMatch[3]) : todayParts.year;
    if (year < MIN_REPORT_YEAR || year > MAX_REPORT_YEAR || day < 1 || day > getDaysInMonth(year, month)) {
      return finalizeParts(null, dayMonthMatch[0]);
    }
    return finalizeParts({ year, month, day }, dayMonthMatch[0]);
  }

  // 4. "Dec 15" / "December 15, 2026"
  const monthDayRegex = new RegExp(
    `(?:\\bon\\s+)?\\b(${MONTH_PATTERN})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?\\b`,
    'i'
  );
  const monthDayMatch = text.match(monthDayRegex);
  if (monthDayMatch) {
    const month = MONTH_NAME_MAP[monthDayMatch[1].toLowerCase()];
    const day = Number(monthDayMatch[2]);
    const year = monthDayMatch[3] ? Number(monthDayMatch[3]) : todayParts.year;
    if (year < MIN_REPORT_YEAR || year > MAX_REPORT_YEAR || day < 1 || day > getDaysInMonth(year, month)) {
      return finalizeParts(null, monthDayMatch[0]);
    }
    return finalizeParts({ year, month, day }, monthDayMatch[0]);
  }

  // 5. Reject relative "tomorrow" as a future date
  const tomorrowMatch = text.match(/(?:\bon\s+)?\btomorrow\b/i);
  if (tomorrowMatch) {
    return finalizeParts(shiftDateParts(todayParts, 1), tomorrowMatch[0]);
  }

  // 6. Relative "yesterday"
  const yesterdayMatch = text.match(/(?:\bon\s+)?\byesterday\b/i);
  if (yesterdayMatch) {
    const yesterdayParts = shiftDateParts(todayParts, -1);
    return finalizeParts(yesterdayParts, yesterdayMatch[0]);
  }

  // 7. Relative "today"
  const todayMatch = text.match(/(?:\bon\s+)?\btoday\b/i);
  if (todayMatch) {
    return finalizeParts(todayParts, todayMatch[0], true);
  }

  // Default: current timestamp (no explicit date in text)
  return {
    ok: true,
    hasExplicitDate: false,
    isToday: true,
    dateParts: todayParts,
    dateKey: `${todayParts.year}-${String(todayParts.month).padStart(2, '0')}-${String(todayParts.day).padStart(2, '0')}`,
    dateLabel: formatDatePartsLabel(todayParts),
    date: now,
    textWithoutDate: text,
  };
}

/**
 * Removes commas inside numeric literals only (e.g. "1,00,000" -> "100000")
 * while keeping sentence punctuation commas intact.
 */
function normalizeNumberCommas(text) {
  return text.replace(/(\d),(?=\d)/g, '$1');
}

function parsePositiveAmount(rawNumStr) {
  const num = Number.parseFloat(rawNumStr);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num * 100) / 100;
}

/**
 * Detailed amount extractor supporting Indian & Western commas, decimals,
 * strict word-bounded currency markers, and quantity/range disambiguation.
 */
function extractAmountDetails(text) {
  if (!text || typeof text !== 'string') {
    return { amount: null, rawMatch: '', ambiguous: false, candidates: [] };
  }

  // Guard explicit negative amounts (including "Rs.-500", "INR-500", "Spent -500 for 20-30 mins")
  const normalizedForNeg = normalizeNumberCommas(text);
  const negativePattern = /(?:^|\s|[₹$]|(?<![a-z0-9])(?:rs\.?|inr|usd))\s*-\s*\d+(?:\.\d+)?\b/gi;
  if (negativePattern.test(normalizedForNeg)) {
    return { amount: null, rawMatch: '', ambiguous: false, candidates: [], negativeDetected: true };
  }

  // Guard amounts with more than 2 decimal places (e.g. 100.125)
  if (/\b\d+\.\d{3,}\b/.test(normalizedForNeg)) {
    return { amount: null, rawMatch: '', ambiguous: false, candidates: [], tooManyDecimals: true };
  }

  const numberToken = '(\\d+(?:,\\d+)*(?:\\.\\d{1,2})?)';

  // Priority 1: Explicit currency prefix/suffix with strict word boundaries on alphabetic codes
  const currencyPrefixRegex = new RegExp(
    `(?:[₹$]|(?<![a-z0-9])(?:rs\\.?|inr|usd))\\s*${numberToken}(?![a-z0-9/-]|\\.\\d)(?:\\s*\\/-)?`,
    'gi'
  );
  const currencySuffixRegex = new RegExp(
    `(?<![a-z0-9.-])${numberToken}\\s*(?:[₹$]|\\/-|(?<![a-z])(?:rs\\.?|inr|usd|rupees)(?![a-z0-9]))`,
    'gi'
  );

  const currencyMatches = [];
  for (const m of text.matchAll(currencyPrefixRegex)) {
    currencyMatches.push({ raw: m[0], numRaw: m[1], index: m.index });
  }
  if (currencyMatches.length === 0) {
    for (const m of text.matchAll(currencySuffixRegex)) {
      currencyMatches.push({ raw: m[0], numRaw: m[1], index: m.index });
    }
  }

  if (currencyMatches.length > 0) {
    const parsedVals = currencyMatches
      .map((m) => ({ ...m, value: parsePositiveAmount(normalizeNumberCommas(m.numRaw)) }))
      .filter((m) => m.value !== null);
    const uniqueVals = new Set(parsedVals.map((m) => m.value));
    if (uniqueVals.size > 1) {
      return { amount: null, rawMatch: '', ambiguous: true, candidates: Array.from(uniqueVals) };
    }
    if (parsedVals.length >= 1) {
      return {
        amount: parsedVals[0].value,
        rawMatch: parsedVals[0].raw,
        ambiguous: false,
        candidates: [parsedVals[0].value],
      };
    }
  }

  // Action verb immediately followed by amount (e.g. "Spent 500", "Received 26,000 salary")
  const verbAmountRegex = new RegExp(
    `\\b(?:spent|spend|paid|pay|bought|purchased|ordered|recharged|received|receive|got|earned|earn|credited|invested|invest)\\s+${numberToken}(?![a-z0-9/-]|\\.\\d)`,
    'i'
  );
  const verbMatch = text.match(verbAmountRegex);
  const verbValue = verbMatch ? parsePositiveAmount(normalizeNumberCommas(verbMatch[1])) : null;
  const verbEnd = verbMatch ? verbMatch.index + verbMatch[0].length : -1;

  // Priority 2: Preposition price marker ("2 coffees for 150", "3 samosas at 60", "lunch @ 250")
  // Excludes hyphenated tokens like "2-day" or "20-30"
  const prepRegex = new RegExp(
    `(?:\\b(?:for|of|at)\\s+${numberToken}(?![a-z0-9/-]|\\.\\d)|@\\s*${numberToken}(?![a-z0-9/-]|\\.\\d))`,
    'gi'
  );
  const prepMatches = [];
  for (const m of text.matchAll(prepRegex)) {
    const numRaw = m[1] || m[2];
    const value = parsePositiveAmount(normalizeNumberCommas(numRaw));
    if (value === null) continue;
    const afterPrep = text.slice(m.index + m[0].length).trim();
    prepMatches.push({
      raw: numRaw,
      value,
      index: m.index,
      afterPrep,
    });
  }

  if (prepMatches.length === 1) {
    const prep = prepMatches[0];
    if (verbMatch && verbValue !== null && prep.value !== verbValue) {
      const between = text.slice(verbEnd, prep.index).trim();
      const hasNounBetween = /\b[a-z]+\b/i.test(between);
      const hasNounAfterPrep = /^[a-z]/i.test(prep.afterPrep);

      if (hasNounBetween && !hasNounAfterPrep) {
        // e.g. "Bought 2 coffees for 150"
        return { amount: prep.value, rawMatch: prep.raw, ambiguous: false, candidates: [prep.value] };
      }
      if (!hasNounBetween && hasNounAfterPrep) {
        // e.g. "Paid 800 for 2 books", "Paid 20 for 25 chocolates", "Paid 100 for 50 eggs"
        return { amount: verbValue, rawMatch: verbMatch[1], ambiguous: false, candidates: [verbValue] };
      }
      // e.g. "Paid 500 for 2" — genuinely ambiguous
      return { amount: null, rawMatch: '', ambiguous: true, candidates: [verbValue, prep.value] };
    }
    return { amount: prep.value, rawMatch: prep.raw, ambiguous: false, candidates: [prep.value] };
  }

  // Collect all standalone positive numeric tokens (skip hyphenated tokens like "2-day" or "20-30")
  const allNumbers = [];
  const allNumRegex = new RegExp(`(?<![a-z0-9.-])${numberToken}(?![a-z0-9/-]|\\.\\d)`, 'gi');
  for (const m of text.matchAll(allNumRegex)) {
    const value = parsePositiveAmount(normalizeNumberCommas(m[1]));
    if (value !== null) {
      allNumbers.push({ raw: m[1], value, index: m.index });
    }
  }

  if (allNumbers.length === 0) {
    return { amount: null, rawMatch: '', ambiguous: false, candidates: [] };
  }

  if (allNumbers.length === 1) {
    return { amount: allNumbers[0].value, rawMatch: allNumbers[0].raw, ambiguous: false, candidates: [allNumbers[0].value] };
  }

  // Two standalone numbers with no currency/preposition cue:
  // Support "Bought 3 shirts 1500" (small count + noun + larger price)
  const first = allNumbers[0];
  const last = allNumbers[allNumbers.length - 1];
  if (allNumbers.length === 2) {
    const textBetween = text.slice(first.index + first.raw.length, last.index).trim();
    const looksLikeCountAndPrice =
      first.value <= 20 &&
      Number.isInteger(first.value) &&
      /^[a-z][a-z\s'-]*$/i.test(textBetween) &&
      last.value > first.value;
    if (looksLikeCountAndPrice) {
      return { amount: last.value, rawMatch: last.raw, ambiguous: false, candidates: [last.value] };
    }
  }

  const uniqueVals = Array.from(new Set(allNumbers.map((m) => m.value)));
  if (uniqueVals.length === 1) {
    return { amount: allNumbers[0].value, rawMatch: allNumbers[0].raw, ambiguous: false, candidates: uniqueVals };
  }

  return { amount: null, rawMatch: '', ambiguous: true, candidates: uniqueVals };
}

/**
 * Backward-compatible helper returning only the numeric amount (or null).
 */
function extractAmount(text) {
  return extractAmountDetails(text).amount;
}

/**
 * Cleans a human-readable description from the parsed message without leaving
 * punctuation debris or clobbering merchant names, initials ("Dr. A. K. Sharma"),
 * or terms ("A/C repair", "Vitamin A tablets").
 */
function cleanDescription(text, matchedAmountRaw, matchedCategory, matchedSubcategory) {
  let cleaned = typeof text === 'string' ? text : '';

  // Remove the exact matched amount token with word-bounded alphabetic currency codes
  if (matchedAmountRaw) {
    const escapedRaw = escapeRegex(String(matchedAmountRaw).trim());
    cleaned = cleaned.replace(
      new RegExp(`(?:[₹$]|(?<![a-z0-9])(?:rs\\.?|inr|usd))\\s*${escapedRaw}(?:\\s*\\/-)?`, 'i'),
      ' '
    );
    cleaned = cleaned.replace(
      new RegExp(`${escapedRaw}\\s*(?:[₹$]|\\/-|(?<![a-z])(?:rs\\.?|inr|usd|rupees)(?![a-z0-9]))`, 'i'),
      ' '
    );
    cleaned = cleaned.replace(new RegExp(`(?<![a-z0-9.-])${escapedRaw}(?![a-z0-9/-])`, 'i'), ' ');
  }

  // Remove leftover standalone currency tokens
  cleaned = cleaned.replace(/(?<![a-z0-9])(?:rs\.?|inr|usd|rupees)(?![a-z0-9])/gi, ' ');
  cleaned = cleaned.replace(/[₹$]/g, ' ');
  cleaned = cleaned.replace(/\/-/g, ' ');

  // Remove common transaction verbs and filler prepositions
  cleaned = cleaned.replace(
    /\b(spent|spend|paid|pay|bought|purchased|purchase|ordered|received|receive|got|earned|earn|credited|invested|invest)\b/gi,
    ' '
  );
  cleaned = cleaned.replace(/\b(on|for|in|from|to|as|at|of|an|the|my)\b/gi, ' ');
  // Strip standalone article "a" only when lowercase and not part of an initial/slash term ("A. K.", "A/C", "Vitamin A")
  cleaned = cleaned.replace(/(?<![a-z0-9])\ba\b(?![./])/g, ' ');

  // Strip stray punctuation debris at edges while preserving internal apostrophes, hyphens, slashes, dots
  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  cleaned = cleaned.replace(/^[,;:\-–—/|@.\s]+|[,;:\-–—/|@.\s]+$/g, '').trim();
  cleaned = cleaned.replace(/\s+([,.;:])/g, '$1');
  cleaned = cleaned.replace(/\s+/g, ' ').trim();

  if (!cleaned || cleaned.length < 2) {
    return matchedSubcategory || matchedCategory || '';
  }

  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

/**
 * Checks whether the cleaned text contains meaningful user-provided detail
 * beyond filler words/verbs/numbers/dates.
 */
function hasMeaningfulDescription(cleanedDesc) {
  if (!cleanedDesc || typeof cleanedDesc !== 'string') return false;
  const alnum = cleanedDesc.replace(/[^a-z0-9]/gi, '');
  return alnum.length >= 2;
}

/**
 * Main natural-language parser.
 *
 * @param {string} text Raw message from Telegram
 * @param {object} [options] Optional { user, now } for timezone-aware date extraction
 * @returns {object} Parse result
 */
function parseTelegramMessage(text, options = {}) {
  if (!text || typeof text !== 'string' || !text.trim()) {
    return {
      success: false,
      needsClarification: false,
      reason: 'Empty message received. Please provide transaction details (e.g., "Spent 150 on lunch").',
    };
  }

  const raw = text.trim();

  // 1. Extract & validate date first so date digits never collide with amounts
  const dateInfo = extractDate(raw, options);
  if (!dateInfo.ok) {
    return {
      success: false,
      needsClarification: false,
      reason: dateInfo.error,
    };
  }

  const workingText = dateInfo.textWithoutDate;
  const lower = workingText.toLowerCase();

  // 2. Extract amount (Indian/Western commas, decimals, word-bounded currency, quantity/range safety)
  const amountDetails = extractAmountDetails(workingText);
  if (amountDetails.negativeDetected) {
    return {
      success: false,
      needsClarification: true,
      reason: 'Amount must be a positive number. Please resend with a positive amount.',
    };
  }
  if (amountDetails.tooManyDecimals) {
    return {
      success: false,
      needsClarification: true,
      reason: 'Amounts can have at most 2 decimal places (e.g., 150.50).',
    };
  }
  if (amountDetails.ambiguous) {
    const sample = amountDetails.candidates.slice(0, 4).join(', ');
    return {
      success: false,
      needsClarification: true,
      reason: `I found multiple numbers (${sample}). Please clarify which one is the transaction amount.`,
    };
  }
  if (!amountDetails.amount) {
    return {
      success: false,
      needsClarification: true,
      reason: 'Could not find a valid positive amount. Try something like "Spent 150 on lunch".',
    };
  }

  const amount = amountDetails.amount;

  // 3. Detect intent signals (distinguish returns, liquidations, and credit card bills cleanly)
  const hasIncomeReturnPhrase = INCOME_RETURN_PHRASE_REGEX.test(lower);
  const hasIncomeVerb = INCOME_VERB_REGEX.test(lower);
  const hasIncomeNoun = INCOME_NOUN_REGEX.test(lower);
  const hasExpenseVerb = EXPENSE_VERB_REGEX.test(lower);
  const hasExpenseNoun = EXPENSE_NOUN_REGEX.test(lower);
  const hasInvestmentAction = INVESTMENT_ACTION_REGEX.test(lower);
  const hasInvestmentLiquidation = INVESTMENT_LIQUIDATION_REGEX.test(lower);
  const hasInvestmentInstrument = INVESTMENT_INSTRUMENT_REGEX.test(lower);

  // Guard investment sales/withdrawals/redemptions so they are NEVER saved as investment purchases
  if (hasInvestmentLiquidation && (hasInvestmentInstrument || hasInvestmentAction)) {
    return {
      success: false,
      needsClarification: true,
      reason:
        'This looks like selling, redeeming, or withdrawing an investment. ' +
        'Please clarify how to record the inflow (e.g., "Received 10000 from stock profit" or "Received 5000 FD interest").',
    };
  }

  const hasStrongIncomeSignal = hasIncomeVerb || hasIncomeNoun || hasIncomeReturnPhrase;
  const hasStrongExpenseSignal = hasExpenseVerb || hasExpenseNoun;
  const hasInvestmentOutflowSignal =
    !hasIncomeReturnPhrase &&
    !hasIncomeVerb &&
    (hasInvestmentAction || (hasInvestmentInstrument && !hasIncomeNoun));

  // Detect conflicting income vs expense indicators
  if (hasStrongIncomeSignal && hasStrongExpenseSignal) {
    return {
      success: false,
      needsClarification: true,
      reason:
        'Your message mixes both expense and income words. Please clarify whether this is an expense or income ' +
        '(e.g., "Spent 500 on ..." or "Received 500 from ...").',
    };
  }
  if (hasInvestmentAction && hasIncomeVerb) {
    return {
      success: false,
      needsClarification: true,
      reason:
        'Your message mixes investment and income words. Please clarify whether you invested money or received a return.',
    };
  }

  // 4. Match category & subcategory strictly with cached word boundaries
  let type = null;
  let category = '';
  let subcategory = '';
  let budgetCategory = '';
  let matchedRule = false;

  if (hasInvestmentOutflowSignal) {
    type = 'expense';
    category = 'Investments';
    budgetCategory = 'Savings/Investment';
    matchedRule = true;
    const invRule = EXPENSE_RULES.find((r) => r.category === 'Investments');
    if (invRule) {
      for (const sub of invRule.subcategories) {
        if (matchAnyKeyword(lower, sub.keywords)) {
          subcategory = sub.name;
          break;
        }
      }
    }
    if (!subcategory) {
      subcategory = 'Other Investments';
    }
  } else if (hasStrongIncomeSignal) {
    type = 'income';
    for (const rule of INCOME_RULES) {
      if (matchAnyKeyword(lower, rule.keywords)) {
        matchedRule = true;
        category = rule.category;
        if (rule.subcategories && rule.subcategories.length > 0) {
          for (const sub of rule.subcategories) {
            if (matchAnyKeyword(lower, sub.keywords)) {
              subcategory = sub.name;
              break;
            }
          }
        }
        break;
      }
    }
    if (!category) category = 'Other';
  } else {
    for (const rule of EXPENSE_RULES) {
      if (rule.category === 'Investments') continue;

      if (rule.subcategories && rule.subcategories.length > 0) {
        for (const sub of rule.subcategories) {
          if (matchAnyKeyword(lower, sub.keywords)) {
            matchedRule = true;
            category = rule.category;
            subcategory = sub.name;
            budgetCategory = rule.budgetCategory || getDefaultBudgetCategory(rule.category);
            break;
          }
        }
      }
      if (matchedRule) break;

      if (rule.keywords && matchAnyKeyword(lower, rule.keywords)) {
        matchedRule = true;
        category = rule.category;
        budgetCategory = rule.budgetCategory || getDefaultBudgetCategory(rule.category);
        break;
      }
    }

    if (matchedRule) {
      type = 'expense';
    } else if (hasStrongExpenseSignal) {
      type = 'expense';
      category = 'Other';
      budgetCategory = 'Want';
    }
  }

  // 5. Clean description from text without date or amount
  const cleanedDesc = cleanDescription(workingText, amountDetails.rawMatch, '', '');
  const hasDesc = hasMeaningfulDescription(cleanedDesc);

  // 6. Ambiguity checks — do NOT silently save uncertain transactions under Other / Want
  if (!type) {
    return {
      success: false,
      needsClarification: true,
      reason:
        `I found an amount of ${amount}, but couldn't tell if it's an expense, income, or investment. ` +
        `Try "Spent ${amount} on ..." or "Received ${amount} from ...".`,
    };
  }

  if (!matchedRule && !hasDesc) {
    const label = type === 'income' ? 'income' : 'expense';
    return {
      success: false,
      needsClarification: true,
      reason:
        `I saw an ${label} of ${amount}, but not what it was for. ` +
        `Please include a description (e.g., "${type === 'income' ? `Received ${amount} salary` : `Spent ${amount} on lunch`}").`,
    };
  }

  const finalDescription = hasDesc ? cleanedDesc : subcategory || category;

  return {
    success: true,
    type,
    amount,
    category,
    subcategory,
    budgetCategory: type === 'expense' ? budgetCategory || getDefaultBudgetCategory(category) : '',
    description: finalDescription,
    date: dateInfo.date,
    dateKey: dateInfo.dateKey,
    dateLabel: dateInfo.dateLabel,
    hasExplicitDate: dateInfo.hasExplicitDate,
  };
}

module.exports = {
  parseTelegramMessage,
  extractAmount,
  extractAmountDetails,
  extractDate,
  cleanDescription,
  matchesKeyword,
  normalizeNumberCommas,
};
