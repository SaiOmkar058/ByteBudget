const test = require('node:test');
const assert = require('node:assert/strict');

const {
  parseTelegramMessage,
  extractAmount,
  extractAmountDetails,
  extractDate,
  cleanDescription,
  matchesKeyword,
  normalizeNumberCommas,
} = require('../services/telegramParser');

const {
  handleIncomingMessage,
  isSemanticDuplicateTransaction,
  recordTransactionFingerprint,
  clearRecentTransactionFingerprints,
  DUPLICATE_TX_WINDOW_MS,
} = require('../services/telegramBot');

const User = require('../models/User');
const Transaction = require('../models/Transaction');

// Fixed reference: 2026-12-30T20:00:00Z = 2026-12-31 01:30:00 IST
const LATE_UTC_NOW = new Date('2026-12-30T20:00:00.000Z');
const MID_DEC_NOW = new Date('2026-12-15T06:00:00.000Z'); // 2026-12-15 11:30 IST

// ─── 1. Word-Boundary Matching (False Positives + Legitimate Keywords) ───────

test('word-boundary matching eliminates substring false positives', () => {
  assert.equal(matchesKeyword('spent 500 on card', 'rd'), false);
  assert.equal(matchesKeyword('board game night', 'rd'), false);
  assert.equal(matchesKeyword('birthday cake', 'rd'), false);
  assert.equal(matchesKeyword('hardware store', 'rd'), false);
  assert.equal(matchesKeyword('movie ticket', 'vi'), false);
  assert.equal(matchesKeyword('doctor visit', 'vi'), false);
  assert.equal(matchesKeyword('team dinner', 'tea'), false);
  assert.equal(matchesKeyword('create account', 'eat'), false);
  assert.equal(matchesKeyword('comfort food', 'mf'), false);

  // Legitimate matches still work (including hyphens & multi-word phrases)
  assert.equal(matchesKeyword('invested 2000 in rd', 'rd'), true);
  assert.equal(matchesKeyword('paid 300 vi recharge', 'vi'), true);
  assert.equal(matchesKeyword('airtel wi-fi bill', 'wi-fi'), true);
  assert.equal(matchesKeyword('mutual fund sip', 'mutual fund'), true);

  // End-to-end parser regressions
  const card = parseTelegramMessage('Spent 500 on card', { now: MID_DEC_NOW });
  assert.equal(card.success, true);
  assert.notEqual(card.category, 'Investments');
  assert.notEqual(card.subcategory, 'Recurring Deposit (RD)');

  const boardGame = parseTelegramMessage('Bought 850 board game', { now: MID_DEC_NOW });
  assert.equal(boardGame.success, true);
  assert.equal(boardGame.category, 'Entertainment');

  const movie = parseTelegramMessage('Spent 350 on movie', { now: MID_DEC_NOW });
  assert.equal(movie.success, true);
  assert.equal(movie.category, 'Entertainment');

  const treatment = parseTelegramMessage('Paid 1200 for treatment', { now: MID_DEC_NOW });
  assert.equal(treatment.success, true);
  assert.equal(treatment.category, 'Healthcare');

  const teamDinner = parseTelegramMessage('Spent 900 on team dinner', { now: MID_DEC_NOW });
  assert.equal(teamDinner.success, true);
  assert.equal(teamDinner.category, 'Food & Dining');
  assert.equal(teamDinner.subcategory, 'Restaurants');

  const investCard = parseTelegramMessage('Invested 1000 in card', { now: MID_DEC_NOW });
  assert.equal(investCard.success, true);
  assert.equal(investCard.category, 'Investments');
  assert.equal(investCard.subcategory, 'Other Investments');
});

test('legitimate expense, investment, and income return phrases classify accurately', () => {
  const sip = parseTelegramMessage('Invested 5000 in SIP', { now: MID_DEC_NOW });
  assert.equal(sip.success, true);
  assert.equal(sip.type, 'expense');
  assert.equal(sip.category, 'Investments');
  assert.equal(sip.subcategory, 'Mutual Fund SIP');
  assert.equal(sip.budgetCategory, 'Savings/Investment');

  const fdInterest = parseTelegramMessage('Received 2500 fd interest', { now: MID_DEC_NOW });
  assert.equal(fdInterest.success, true);
  assert.equal(fdInterest.type, 'income');
  assert.equal(fdInterest.category, 'Interest Income');

  const rentReceived = parseTelegramMessage('Received 15,000 rent received', { now: MID_DEC_NOW });
  assert.equal(rentReceived.success, true);
  assert.equal(rentReceived.type, 'income');
  assert.equal(rentReceived.category, 'Rental Income');

  const rentPaid = parseTelegramMessage('Paid 12,000 for house rent', { now: MID_DEC_NOW });
  assert.equal(rentPaid.success, true);
  assert.equal(rentPaid.type, 'expense');
  assert.equal(rentPaid.category, 'Housing & Rent');

  const family = parseTelegramMessage('Spent 3000 for parents', { now: MID_DEC_NOW });
  assert.equal(family.success, true);
  assert.equal(family.category, 'Family & Personal');
  assert.equal(family.budgetCategory, 'Need');
});

// ─── 2. Amount Extraction (Indian/Western Commas, Decimals, Quantities) ──────

test('amount extraction parses Indian formats, decimals, and ignores quantities/dates', () => {
  assert.equal(normalizeNumberCommas('1,00,000'), '100000');
  assert.equal(normalizeNumberCommas('Spent 500, lunch'), 'Spent 500, lunch');

  assert.equal(extractAmount('Received 1,00,000 salary'), 100000);
  assert.equal(extractAmount('Paid 25,000 rent'), 25000);
  assert.equal(extractAmount('Invested ₹1,23,456.75 in SIP'), 123456.75);
  assert.equal(extractAmount('Paid rs. 250.50 for wifi'), 250.5);
  assert.equal(extractAmount('Spent 500/- on petrol'), 500);
  assert.equal(extractAmount('Bought lunch $45.99'), 45.99);
  assert.equal(extractAmount('Spent 150 rupees on snacks'), 150);

  // Quantity vs price disambiguation
  assert.equal(extractAmount('2 coffees for 150'), 150);
  assert.equal(extractAmount('3 samosas at 60'), 60);
  assert.equal(extractAmount('Bought 3 shirts 1500'), 1500);
  assert.equal(extractAmount('Paid 800 for 2 books'), 800);

  // Date digits never grabbed as amount
  const dmyParsed = parseTelegramMessage('15-12-2026 spent 450 on groceries', { now: MID_DEC_NOW });
  assert.equal(dmyParsed.success, true);
  assert.equal(dmyParsed.amount, 450);

  const monthParsed = parseTelegramMessage('Spent 250 on lunch on 15 Dec', { now: MID_DEC_NOW });
  assert.equal(monthParsed.success, true);
  assert.equal(monthParsed.amount, 250);

  // Negative & multiple ambiguous numbers
  assert.equal(extractAmountDetails('Spent -500 on lunch').negativeDetected, true);
  assert.equal(extractAmountDetails('Spent 200 500 on lunch').ambiguous, true);
});

// ─── 3. Natural-Language Date Extraction (IST-aware) ─────────────────────────

test('extractDate supports today, yesterday, and explicit dates with IST rollover', () => {
  // At 2026-12-30T20:00:00Z, IST is 2026-12-31 01:30
  const yesterday = extractDate('Paid 800 yesterday for electricity', { now: LATE_UTC_NOW });
  assert.equal(yesterday.ok, true);
  assert.equal(yesterday.dateKey, '2026-12-30');
  assert.equal(yesterday.date.toISOString(), '2026-12-30T00:00:00.000Z');
  assert.equal(yesterday.textWithoutDate, 'Paid 800 for electricity');

  const today = extractDate('Spent 120 coffee today', { now: LATE_UTC_NOW });
  assert.equal(today.ok, true);
  assert.equal(today.dateKey, '2026-12-31');
  assert.equal(today.isToday, true);

  const slash = extractDate('Spent 300 lunch 10/12/2026', { now: MID_DEC_NOW });
  assert.equal(slash.ok, true);
  assert.equal(slash.dateKey, '2026-12-10');

  const iso = extractDate('2026-12-05 paid 999 internet', { now: MID_DEC_NOW });
  assert.equal(iso.ok, true);
  assert.equal(iso.dateKey, '2026-12-05');

  const monthFirst = extractDate('Dec 12, 2026 bought 500 books', { now: MID_DEC_NOW });
  assert.equal(monthFirst.ok, true);
  assert.equal(monthFirst.dateKey, '2026-12-12');

  // Invalid & future dates rejected
  const invalid = extractDate('Spent 100 lunch 31-02-2026', { now: MID_DEC_NOW });
  assert.equal(invalid.ok, false);
  const future = extractDate('Spent 100 lunch 20-12-2026', { now: MID_DEC_NOW });
  assert.equal(future.ok, false);
  assert.match(future.error, /future date/i);
});

// ─── 4. Ambiguity & Clarification Handling ───────────────────────────────────

test('ambiguous or underspecified messages request clarification instead of saving Other/Want', () => {
  const cases = [
    'Spent 500',
    'Paid 1200',
    '500',
    '500 today',
    'Received 1000',
    'Spent 200 received 500',
    'Paid 500 cashback',
    'Spent 200 500 on lunch',
    'Invested 1000 received 200',
    'Spent 250 on 15 Dec',
  ];

  for (const msg of cases) {
    const res = parseTelegramMessage(msg, { now: MID_DEC_NOW });
    assert.equal(res.success, false, `Expected "${msg}" to NOT silently save`);
    assert.equal(res.needsClarification, true, `Expected "${msg}" to ask for clarification`);
    assert.ok(res.reason && res.reason.length > 10);
  }
});

// ─── 5. Description Cleanup ──────────────────────────────────────────────────

test('cleanDescription strips punctuation debris while preserving merchant names and acronyms', () => {
  const salary = parseTelegramMessage('Received 26,000 salary.', { now: MID_DEC_NOW });
  assert.equal(salary.description, 'Salary');

  const wifi = parseTelegramMessage('Paid 800 for Airtel Wi-Fi bill', { now: MID_DEC_NOW });
  assert.equal(wifi.description, 'Airtel Wi-Fi bill');

  const dmart = parseTelegramMessage('Bought 450 DMart groceries,', { now: MID_DEC_NOW });
  assert.equal(dmart.description, 'DMart groceries');

  const dr = parseTelegramMessage('Paid 500 for Dr. Sharma clinic', { now: MID_DEC_NOW });
  assert.equal(dr.description, 'Dr. Sharma clinic');

  const mcd = parseTelegramMessage("Spent 350 on McDonald's burger", { now: MID_DEC_NOW });
  assert.equal(mcd.description, "McDonald's burger");

  assert.equal(cleanDescription('  — lunch,  ', '150', 'Food', 'Restaurants'), 'Lunch');
});

// ─── 6. Semantic Duplicate Protection & End-to-End Dispatcher ────────────────

test('semantic duplicate protection blocks accidental resends within window without blocking legitimate entries', () => {
  clearRecentTransactionFingerprints();
  const base = {
    type: 'expense',
    amount: 150,
    dateKey: '2026-12-15',
    description: 'Lunch',
    category: 'Food & Dining',
  };

  recordTransactionFingerprint('user-A', base, 10000);
  // Same user, same txn within 60s -> duplicate
  assert.equal(isSemanticDuplicateTransaction('user-A', base, 10000 + 5000), true);
  // Case/whitespace-insensitive match
  assert.equal(
    isSemanticDuplicateTransaction('user-A', { ...base, description: '  lunch  ' }, 10000 + 5000),
    true
  );
  // Different user -> allowed
  assert.equal(isSemanticDuplicateTransaction('user-B', base, 10000 + 5000), false);
  // Different description -> allowed
  assert.equal(isSemanticDuplicateTransaction('user-A', { ...base, description: 'Lunch 2' }, 10000 + 5000), false);
  // Different date -> allowed
  assert.equal(isSemanticDuplicateTransaction('user-A', { ...base, dateKey: '2026-12-14' }, 10000 + 5000), false);
  // After window expires -> allowed
  assert.equal(isSemanticDuplicateTransaction('user-A', base, 10000 + DUPLICATE_TX_WINDOW_MS + 1), false);

  clearRecentTransactionFingerprints();
});

test('handleIncomingMessage integrates clarification, explicit date saving, and duplicate skipping without poisoning cache on DB failure', async () => {
  clearRecentTransactionFingerprints();
  const sent = [];
  const saved = [];
  const mockBot = {
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true };
    },
  };

  const origFindOne = User.findOne;
  const origCreate = Transaction.create;

  try {
    User.findOne = async () => ({
      _id: 'user-t3-001',
      name: 'Omkar',
      email: 'omkar@example.com',
      preferences: { currency: 'INR' },
    });

    // Ambiguous message asks for clarification and does NOT write to DB
    Transaction.create = async (doc) => {
      saved.push(doc);
      return doc;
    };
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 321, type: 'private' }, message_id: 500, text: 'Spent 500' },
      { now: MID_DEC_NOW }
    );
    assert.equal(saved.length, 0);
    assert.match(sent[0].text, /Need a quick clarification/i);

    // Valid message with yesterday saves with yesterday's UTC midnight date
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 321, type: 'private' }, message_id: 501, text: 'Spent 150 yesterday on lunch' },
      { now: MID_DEC_NOW }
    );
    assert.equal(saved.length, 1);
    assert.equal(saved[0].amount, 150);
    assert.equal(saved[0].date.toISOString(), '2026-12-14T00:00:00.000Z');
    assert.match(sent[1].text, /Transaction added successfully/);

    // Identical resend with new message_id inside 60s is skipped as duplicate
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 321, type: 'private' }, message_id: 502, text: 'Spent 150 yesterday on lunch' },
      { now: new Date(MID_DEC_NOW.getTime() + 10000) }
    );
    assert.equal(saved.length, 1);
    assert.match(sent[2].text, /Possible duplicate skipped/i);

    // DB failure must NOT poison duplicate cache
    Transaction.create = async () => {
      throw new Error('temporary DB error');
    };
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 321, type: 'private' }, message_id: 503, text: 'Spent 220 on chai' },
      { now: MID_DEC_NOW }
    );
    assert.match(sent[3].text, /Failed to record transaction/i);

    // Retry immediately succeeds because previous write failed
    Transaction.create = async (doc) => {
      saved.push(doc);
      return doc;
    };
    await handleIncomingMessage(
      mockBot,
      { chat: { id: 321, type: 'private' }, message_id: 504, text: 'Spent 220 on chai' },
      { now: new Date(MID_DEC_NOW.getTime() + 2000) }
    );
    assert.equal(saved.length, 2);
    assert.equal(saved[1].amount, 220);
  } finally {
    clearRecentTransactionFingerprints();
    User.findOne = origFindOne;
    Transaction.create = origCreate;
  }
});

test('T3 review regressions: word-bounded currency, credit card, negative guard, ranges, liquidations, initials, and concurrent race', async () => {
  // High #1: alphabetic currency prefixes/suffixes require word boundaries (never corrupt amount to trailing number)
  for (const ambiguousTrailing of [
    'Paid 300 hours 2',
    'Paid 2000 for repairs 5',
    'Spent 800 on burgers 2',
    'Bought 1200 flowers 2',
  ]) {
    const details = extractAmountDetails(ambiguousTrailing);
    assert.equal(details.amount, null, `Expected "${ambiguousTrailing}" to NOT silently extract wrong number`);
    assert.equal(details.ambiguous, true, `Expected "${ambiguousTrailing}" to ask for clarification`);
  }
  assert.equal(extractAmount('Paid 500 for 2 usdabc'), 500);
  assert.equal(extractAmount('Spent 500rs on lunch'), 500);

  // High #2: credit card never misclassified as income or conflicting words
  const ccBill = parseTelegramMessage('Paid 5000 credit card bill', { now: MID_DEC_NOW });
  assert.equal(ccBill.success, true);
  assert.equal(ccBill.type, 'expense');
  assert.equal(ccBill.category, 'Loan & EMI');

  const ccBare = parseTelegramMessage('500 credit card', { now: MID_DEC_NOW });
  assert.equal(ccBare.success, true);
  assert.equal(ccBare.type, 'expense');
  assert.equal(ccBare.category, 'Loan & EMI');

  // Medium #3: attached currency negative guard & range coexistence
  assert.equal(extractAmountDetails('Paid Rs.-500 on lunch').negativeDetected, true);
  assert.equal(extractAmountDetails('Spent INR-500 on lunch').negativeDetected, true);
  assert.equal(extractAmountDetails('Spent -500 for 20-30 mins cab').negativeDetected, true);

  // Medium #4: durations, hyphenated counts, larger counts, bare trailing count
  const cabRange = parseTelegramMessage('Spent 150 for 20-30 mins cab', { now: MID_DEC_NOW });
  assert.equal(cabRange.success, true);
  assert.equal(cabRange.amount, 150);
  assert.equal(cabRange.category, 'Transport');

  const tripDays = parseTelegramMessage('Paid 500 for 2-day trip', { now: MID_DEC_NOW });
  assert.equal(tripDays.success, true);
  assert.equal(tripDays.amount, 500);
  assert.equal(tripDays.category, 'Travel');

  assert.equal(extractAmount('Paid 20 for 25 chocolates'), 20);
  assert.equal(extractAmount('Paid 100 for 50 eggs'), 100);
  assert.equal(extractAmountDetails('Paid 500 for 2').ambiguous, true);

  // Medium #5: investment liquidations ask for clarification instead of logging purchases
  for (const liq of ['Sold stocks 10000', 'Withdrew 5000 from FD', 'Redeemed 2000 MF']) {
    const r = parseTelegramMessage(liq, { now: MID_DEC_NOW });
    assert.equal(r.success, false, `Expected "${liq}" to NOT log as investment expense`);
    assert.equal(r.needsClarification, true);
  }

  // Medium #6: description cleanup preserves initials, slash terms, and uppercase Vitamin A
  assert.equal(
    parseTelegramMessage('Paid 500 to Dr. A. K. Sharma', { now: MID_DEC_NOW }).description,
    'Dr. A. K. Sharma'
  );
  assert.equal(
    parseTelegramMessage('Paid 500 for A/C repair', { now: MID_DEC_NOW }).description,
    'A/C repair'
  );
  assert.equal(
    parseTelegramMessage('Bought 300 Vitamin A tablets', { now: MID_DEC_NOW }).description,
    'Vitamin A tablets'
  );

  // Low #9: Rental Income, tomorrow rejection, and max 2 decimals
  const rentIn = parseTelegramMessage('Received 15000 rent', { now: MID_DEC_NOW });
  assert.equal(rentIn.success, true);
  assert.equal(rentIn.type, 'income');
  assert.equal(rentIn.category, 'Rental Income');

  const tomorrow = parseTelegramMessage('Spent 500 tomorrow on lunch', { now: MID_DEC_NOW });
  assert.equal(tomorrow.success, false);
  assert.match(tomorrow.reason, /future date/i);

  const threeDec = parseTelegramMessage('Spent 100.125 on coffee', { now: MID_DEC_NOW });
  assert.equal(threeDec.success, false);
  assert.match(threeDec.reason, /2 decimal/i);

  // Low #7: concurrent identical messages blocked by in-flight lock
  clearRecentTransactionFingerprints();
  const origFindOne = User.findOne;
  const origCreate = Transaction.create;
  let createCalls = 0;
  let releaseDb;
  const sent = [];
  const mockBot = {
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true };
    },
  };

  try {
    User.findOne = async () => ({
      _id: 'user-race-1',
      name: 'Race',
      email: 'r@example.com',
      preferences: { currency: 'INR' },
    });
    Transaction.create = async (doc) => {
      createCalls += 1;
      await new Promise((resolve) => {
        releaseDb = resolve;
      });
      return doc;
    };

    const p1 = handleIncomingMessage(
      mockBot,
      { chat: { id: 444, type: 'private' }, message_id: 901, text: 'Spent 150 on lunch' },
      { now: MID_DEC_NOW }
    );
    await new Promise((r) => setImmediate(r));
    const p2 = handleIncomingMessage(
      mockBot,
      { chat: { id: 444, type: 'private' }, message_id: 902, text: 'Spent 150 on lunch' },
      { now: MID_DEC_NOW }
    );
    await new Promise((r) => setImmediate(r));
    releaseDb();
    await Promise.all([p1, p2]);

    assert.equal(createCalls, 1);
    assert.ok(sent.some((m) => /Possible duplicate skipped/i.test(m.text)));
    assert.ok(sent.some((m) => /Transaction added successfully/i.test(m.text)));
  } finally {
    clearRecentTransactionFingerprints();
    User.findOne = origFindOne;
    Transaction.create = origCreate;
  }
});
