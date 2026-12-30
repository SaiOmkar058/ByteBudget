const test = require('node:test');
const assert = require('node:assert/strict');

const {
  DEFAULT_TIMEZONE,
  isValidTimeZone,
  resolveTimeZone,
  formatDisplayDate,
  getZonedDateParts,
} = require('../utils/dateUtils');

const {
  DEFAULT_CURRENCY,
  resolveCurrency,
  formatCurrency,
} = require('../utils/currency');

const {
  escapeHtml,
  isPrivateChat,
  parseCommand,
  isCommandForBot,
  buildBalanceMessage,
  buildRecentTransactionsMessage,
  buildStartLinkedMessage,
  buildUnknownCommandMessage,
  buildTransactionConfirmationMessage,
} = require('../utils/telegramFormat');

const { calculateBalanceSummary } = require('../services/financeService');
const {
  sanitizeTelegramText,
  handleIncomingMessage,
  getLinkAttemptState,
  recordFailedLinkAttempt,
  clearFailedLinkAttempts,
  isDuplicateMessage,
} = require('../services/telegramBot');

const User = require('../models/User');
const Transaction = require('../models/Transaction');

// ─── Date & Timezone Utilities ───────────────────────────────────────────────

test('DEFAULT_TIMEZONE is Asia/Kolkata and resolveTimeZone falls back safely', () => {
  assert.equal(DEFAULT_TIMEZONE, 'Asia/Kolkata');
  assert.equal(isValidTimeZone('Asia/Kolkata'), true);
  assert.equal(isValidTimeZone('Invalid/Zone_Name'), false);
  assert.equal(resolveTimeZone(null), 'Asia/Kolkata');
  assert.equal(resolveTimeZone({ preferences: {} }), 'Asia/Kolkata');
  assert.equal(resolveTimeZone({ preferences: { timezone: 'Invalid/TZ' } }), 'Asia/Kolkata');
  assert.equal(resolveTimeZone({ preferences: { timezone: 'America/New_York' } }), 'America/New_York');
});

test('formatDisplayDate shifts late-night UTC timestamps into IST calendar date', () => {
  // 2026-12-30T20:00:00Z is 2026-12-31 01:30:00 IST
  const formattedIst = formatDisplayDate('2026-12-30T20:00:00.000Z', {
    locale: 'en-IN',
    timeZone: 'Asia/Kolkata',
  });
  assert.match(formattedIst, /31\s+Dec\s+2026/);

  const parts = getZonedDateParts('2026-12-30T20:00:00.000Z', 'Asia/Kolkata');
  assert.deepEqual(parts, { year: 2026, month: 12, day: 31 });

  // Invalid date returns em-dash
  assert.equal(formatDisplayDate('not-a-date'), '—');
});

test('formatDisplayDate preserves UTC midnight date strings in IST without backward shift', () => {
  const formatted = formatDisplayDate('2026-12-15T00:00:00.000Z', {
    locale: 'en-IN',
    timeZone: 'Asia/Kolkata',
  });
  assert.match(formatted, /15\s+Dec\s+2026/);
});

// ─── Currency Formatting ─────────────────────────────────────────────────────

test('formatCurrency respects user currency, decimals, signs, and multi-char spacing', () => {
  assert.equal(resolveCurrency(undefined), DEFAULT_CURRENCY);
  assert.equal(resolveCurrency('usd'), 'USD');
  assert.equal(resolveCurrency('UNKNOWN'), 'INR');

  assert.equal(formatCurrency(100000, 'INR'), '₹1,00,000');
  assert.equal(formatCurrency(150.5, 'INR'), '₹150.50');
  assert.equal(formatCurrency(-500, 'INR'), '-₹500');
  assert.equal(formatCurrency(-0.001, 'INR'), '₹0');
  assert.equal(formatCurrency(1250, 'USD'), '$1,250');
  assert.equal(formatCurrency(5000, 'AED'), 'AED 5,000');
});

// ─── Telegram Escaping, Command Parsing & Chat Guard ─────────────────────────

test('escapeHtml neutralizes HTML special characters cleanly', () => {
  assert.equal(escapeHtml('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
  assert.equal(escapeHtml('john_doe*1@example.com'), 'john_doe*1@example.com');
  assert.equal(escapeHtml(null), '');
});

test('parseCommand and isCommandForBot handle @BotName suffixes and args', () => {
  assert.equal(parseCommand('Spent 150 on lunch'), null);
  assert.deepEqual(parseCommand('/balance'), {
    command: 'balance',
    botUsername: null,
    args: '',
  });
  assert.deepEqual(parseCommand('/LINK@ByteBudget_ExpenseBot a3f9c1  '), {
    command: 'link',
    botUsername: 'ByteBudget_ExpenseBot',
    args: 'a3f9c1',
  });
  assert.deepEqual(parseCommand('/recent@OtherBot'), {
    command: 'recent',
    botUsername: 'OtherBot',
    args: '',
  });

  assert.equal(isCommandForBot(parseCommand('/balance'), 'ByteBudget_ExpenseBot'), true);
  assert.equal(
    isCommandForBot(parseCommand('/balance@bytebudget_expensebot'), 'ByteBudget_ExpenseBot'),
    true
  );
  assert.equal(
    isCommandForBot(parseCommand('/balance@OtherBot'), 'ByteBudget_ExpenseBot'),
    false
  );
});

test('isPrivateChat only allows private 1:1 chats', () => {
  assert.equal(isPrivateChat({ chat: { id: 1, type: 'private' } }), true);
  assert.equal(isPrivateChat({ chat: { id: -100, type: 'supergroup' } }), false);
  assert.equal(isPrivateChat({ chat: { id: -50, type: 'group' } }), false);
  assert.equal(isPrivateChat({ chat: { id: 1 } }), false);
});

// ─── Message Builders & Escaping Safety ──────────────────────────────────────

test('message builders escape special chars and format user currency & timezone', () => {
  const user = {
    name: 'Omkar <Dev>_1',
    email: 'user_test+1@example.com',
    preferences: { currency: 'USD' },
  };

  const startMsg = buildStartLinkedMessage(user);
  assert.match(startMsg, /Omkar &lt;Dev&gt;_1/);
  assert.match(startMsg, /user_test\+1@example\.com/);

  const balMsg = buildBalanceMessage(user, {
    totalIncome: 5000,
    totalExpenses: 1200.5,
    balance: 3799.5,
    transactionCount: 3,
  });
  assert.match(balMsg, /USD/);
  assert.match(balMsg, /\$5,000/);
  assert.match(balMsg, /\$1,200\.50/);
  assert.match(balMsg, /\+\$3,799\.50/);

  const recentMsg = buildRecentTransactionsMessage(user, [
    {
      type: 'expense',
      amount: 42.5,
      category: 'Food & Dining',
      subcategory: 'Snacks',
      description: 'Tea & <Samosa>_test',
      date: '2026-12-30T20:00:00.000Z',
    },
  ]);
  assert.match(recentMsg, /Tea &amp; &lt;Samosa&gt;_test/);
  assert.match(recentMsg, /Food &amp; Dining \(Snacks\)/);
  assert.match(recentMsg, /\$42\.50/);
  assert.match(recentMsg, /Asia\/Kolkata/);

  const unknownMsg = buildUnknownCommandMessage('today<x>');
  assert.match(unknownMsg, /\/today&lt;x&gt;/);

  const confirmMsg = buildTransactionConfirmationMessage(user, {
    type: 'expense',
    amount: 100,
    category: 'Investments',
    subcategory: 'Mutual Fund SIP',
    description: 'SIP <Dec>',
    budgetCategory: 'Savings/Investment',
    date: '2026-12-30T20:00:00.000Z',
  });
  assert.match(confirmMsg, /SIP &lt;Dec&gt;/);
  assert.match(confirmMsg, /Savings\/Investment/);
  assert.match(confirmMsg, /\$100/);
});

// ─── Shared Finance Service Calculation ──────────────────────────────────────

test('calculateBalanceSummary aggregates income, expenses, balance, and count', () => {
  const result = calculateBalanceSummary([
    { type: 'income', amount: 26000 },
    { type: 'income', amount: 500.5 },
    { type: 'expense', amount: 1200 },
    { type: 'expense', amount: 300.25 },
    { type: 'other', amount: 999 }, // ignored safely
  ]);
  assert.equal(result.totalIncome, 26500.5);
  assert.equal(result.totalExpenses, 1500.25);
  assert.equal(result.balance, 25000.25);
  assert.equal(result.transactionCount, 5);

  assert.deepEqual(calculateBalanceSummary([]), {
    totalIncome: 0,
    totalExpenses: 0,
    balance: 0,
    transactionCount: 0,
  });
});

// ─── Sanitizer, Dedup, and Rate Limiting ─────────────────────────────────────

test('sanitizeTelegramText redacts bot token and URL segments', () => {
  const fakeToken = '123456:FAKE_SECRET_TOKEN_ABC';
  const raw = `Request failed: https://api.telegram.org/bot${fakeToken}/getUpdates?offset=1`;
  const clean = sanitizeTelegramText(raw, fakeToken);
  assert.doesNotMatch(clean, /FAKE_SECRET_TOKEN_ABC/);
  assert.match(clean, /\[REDACTED/);
});

test('per-chat link rate limiter enforces 5 failed attempts and clears cleanly', () => {
  const chatId = 'test-rate-limit-chat-1';
  clearFailedLinkAttempts(chatId);
  for (let i = 0; i < 4; i++) {
    recordFailedLinkAttempt(chatId, 1000);
    assert.equal(getLinkAttemptState(chatId, 1000).isLimited, false);
  }
  recordFailedLinkAttempt(chatId, 1000);
  assert.equal(getLinkAttemptState(chatId, 1000).isLimited, true);
  // Resets after 5-minute window
  assert.equal(getLinkAttemptState(chatId, 1000 + 5 * 60 * 1000 + 1).isLimited, false);
  clearFailedLinkAttempts(chatId);
});

test('isDuplicateMessage deduplicates matching chatId+messageId', () => {
  assert.equal(isDuplicateMessage('dup-test-chat', 9001), false);
  assert.equal(isDuplicateMessage('dup-test-chat', 9001), true);
  assert.equal(isDuplicateMessage('dup-test-chat', 9002), false);
});

// ─── Dispatcher Behavior (Mocked Bot + Stubbed DB Calls) ─────────────────────

test('handleIncomingMessage enforces private chat, @BotName filter, and unknown command reply', async () => {
  const sent = [];
  const mockBot = {
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true };
    },
  };

  // Group chat command is blocked
  await handleIncomingMessage(mockBot, {
    chat: { id: -1001, type: 'group' },
    message_id: 1,
    text: '/balance',
  });
  assert.equal(sent.length, 1);
  assert.match(sent[0].text, /Private chat required/i);
  assert.equal(sent[0].options.parse_mode, 'HTML');

  // Group chat plain text is silently ignored
  await handleIncomingMessage(mockBot, {
    chat: { id: -1001, type: 'group' },
    message_id: 2,
    text: 'Spent 150 on lunch',
  });
  assert.equal(sent.length, 1);

  // Command targeting another bot is ignored
  await handleIncomingMessage(
    mockBot,
    {
      chat: { id: 42, type: 'private' },
      message_id: 3,
      text: '/balance@SomeOtherBot',
    },
    { botUsername: 'ByteBudget_ExpenseBot' }
  );
  assert.equal(sent.length, 1);

  // Unknown command gets helpful HTML reply
  await handleIncomingMessage(
    mockBot,
    {
      chat: { id: 42, type: 'private' },
      message_id: 4,
      text: '/notacommand@ByteBudget_ExpenseBot',
    },
    { botUsername: 'ByteBudget_ExpenseBot' }
  );
  assert.equal(sent.length, 2);
  assert.match(sent[1].text, /Unknown command/);
  assert.match(sent[1].text, /\/notacommand/);
});

test('handleIncomingMessage routes /balance, /recent, and /unlink with user isolation & stubs', async () => {
  const sent = [];
  const mockBot = {
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true };
    },
  };

  const origFindOne = User.findOne;
  const origFindOneAndUpdate = User.findOneAndUpdate;
  const origTxFind = Transaction.find;

  const fakeUser = {
    _id: 'user-id-abc',
    name: 'Test_User',
    email: 'test_user@example.com',
    preferences: { currency: 'USD' },
  };

  let capturedUnlinkUpdate = null;
  let capturedSort = null;

  try {
    User.findOne = async () => fakeUser;
    User.findOneAndUpdate = async (filter, update) => {
      capturedUnlinkUpdate = { filter, update };
      return fakeUser;
    };
    Transaction.find = (query) => {
      assert.equal(query.user, 'user-id-abc');
      return {
        select: () => ({
          lean: async () => [
            { type: 'income', amount: 1000 },
            { type: 'expense', amount: 250 },
          ],
        }),
        sort: (sortSpec) => {
          capturedSort = sortSpec;
          return {
            limit: () => ({
              lean: async () => [
                {
                  type: 'expense',
                  amount: 250,
                  category: 'Food & Dining',
                  subcategory: 'Restaurants',
                  description: 'Dinner <VIP>',
                  date: '2026-12-30T20:00:00.000Z',
                },
              ],
            }),
          };
        },
      };
    };

    await handleIncomingMessage(mockBot, {
      chat: { id: 777, type: 'private' },
      message_id: 10,
      text: '/balance',
    });
    assert.match(sent[0].text, /\$1,000/);
    assert.match(sent[0].text, /\$250/);
    assert.match(sent[0].text, /\+\$750/);

    await handleIncomingMessage(mockBot, {
      chat: { id: 777, type: 'private' },
      message_id: 11,
      text: '/recent',
    });
    assert.deepEqual(capturedSort, { date: -1, createdAt: -1, _id: -1 });
    assert.match(sent[1].text, /Dinner &lt;VIP&gt;/);
    assert.match(sent[1].text, /\$250/);

    await handleIncomingMessage(mockBot, {
      chat: { id: 777, type: 'private' },
      message_id: 12,
      text: '/unlink',
    });
    assert.deepEqual(capturedUnlinkUpdate.filter, { telegramChatId: '777' });
    assert.deepEqual(capturedUnlinkUpdate.update.$unset, { telegramChatId: 1 });
    assert.match(sent[2].text, /unlinked from ByteBudget/);
  } finally {
    User.findOne = origFindOne;
    User.findOneAndUpdate = origFindOneAndUpdate;
    Transaction.find = origTxFind;
  }
});

test('malformed slash strings never fall through to NL transaction logging', async () => {
  const sent = [];
  const mockBot = {
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true };
    },
  };

  let createdCount = 0;
  const origFindOne = User.findOne;
  const origCreate = Transaction.create;

  try {
    User.findOne = async () => ({
      _id: 'user-id-abc',
      name: 'Test',
      email: 'test@example.com',
      preferences: { currency: 'INR' },
    });
    Transaction.create = async () => {
      createdCount += 1;
      return {};
    };

    await handleIncomingMessage(mockBot, {
      chat: { id: 888, type: 'private' },
      message_id: 21,
      text: '/foo-bar 50',
    });
    assert.equal(createdCount, 0);
    assert.equal(sent.length, 1);
    assert.match(sent[0].text, /Unknown command/);
    assert.match(sent[0].text, /\/foo-bar/);

    await handleIncomingMessage(mockBot, {
      chat: { id: 888, type: 'private' },
      message_id: 22,
      text: '/today<x>',
    });
    assert.equal(createdCount, 0);
    assert.equal(sent.length, 2);
    assert.match(sent[1].text, /\/today&lt;x&gt;/);

    // Malformed slash string in group chat is silently ignored
    await handleIncomingMessage(mockBot, {
      chat: { id: -999, type: 'group' },
      message_id: 23,
      text: '/foo-bar 50',
    });
    assert.equal(sent.length, 2);
  } finally {
    User.findOne = origFindOne;
    Transaction.create = origCreate;
  }
});

test('formatting guards against +₹0, -₹0, and overly long descriptions', () => {
  const inrUser = { name: 'A', email: 'a@b.com', preferences: { currency: 'INR' } };
  const bal = buildBalanceMessage(inrUser, {
    totalIncome: 0.001,
    totalExpenses: 0,
    balance: 0.001,
    transactionCount: 1,
  });
  assert.doesNotMatch(bal, /\+₹0/);
  assert.match(bal, /<b>₹0<\/b>/);

  const longDesc = 'x'.repeat(500);
  const recent = buildRecentTransactionsMessage(inrUser, [
    {
      type: 'expense',
      amount: 0,
      category: 'Other',
      description: longDesc,
      date: '2026-12-30T10:00:00.000Z',
    },
    {
      type: 'expense',
      amount: -50,
      category: 'Other',
      description: 'edge',
      date: '2026-12-30T10:00:00.000Z',
    },
  ]);
  assert.doesNotMatch(recent, /-₹0/);
  assert.doesNotMatch(recent, /--₹50/);
  assert.ok(recent.length < 4096);
  assert.match(recent, /…/);
});

test('handleIncomingMessage covers /start, /help, and /link edge cases', async () => {
  const sent = [];
  const mockBot = {
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true };
    },
  };

  const origFindOne = User.findOne;
  const origUpdateOne = User.updateOne;
  const origFindOneAndUpdate = User.findOneAndUpdate;
  const testChat = 999123;
  clearFailedLinkAttempts(testChat);

  try {
    // /start unlinked & /help
    User.findOne = async () => null;
    await handleIncomingMessage(mockBot, {
      chat: { id: testChat, type: 'private' },
      message_id: 30,
      text: '/start',
    });
    assert.match(sent[0].text, /Welcome to ByteBudget Bot/);

    await handleIncomingMessage(mockBot, {
      chat: { id: testChat, type: 'private' },
      message_id: 31,
      text: '/help',
    });
    assert.match(sent[1].text, /ByteBudget Bot Help/);

    // Invalid code
    await handleIncomingMessage(mockBot, {
      chat: { id: testChat, type: 'private' },
      message_id: 32,
      text: '/link BAD123',
    });
    assert.match(sent[2].text, /Invalid linking code/);

    // Expired code
    let expiredCleared = false;
    User.findOne = async () => ({
      _id: 'u1',
      telegramLinkingCode: { code: 'EXP123', expiresAt: new Date(Date.now() - 1000) },
    });
    User.updateOne = async () => {
      expiredCleared = true;
    };
    await handleIncomingMessage(mockBot, {
      chat: { id: testChat, type: 'private' },
      message_id: 33,
      text: '/link EXP123',
    });
    assert.equal(expiredCleared, true);
    assert.match(sent[3].text, /expired/);

    // Already linked to another account
    User.findOne = async (query) => {
      if (query['telegramLinkingCode.code']) {
        return {
          _id: 'u2',
          telegramLinkingCode: { code: 'DUP123', expiresAt: new Date(Date.now() + 60000) },
        };
      }
      return { _id: 'other-user', email: 'other_acct@example.com' };
    };
    await handleIncomingMessage(mockBot, {
      chat: { id: testChat, type: 'private' },
      message_id: 34,
      text: '/link DUP123',
    });
    assert.match(sent[4].text, /already linked/);
    assert.match(sent[4].text, /other_acct@example\.com/);

    // Successful link
    User.findOne = async (query) => {
      if (query['telegramLinkingCode.code']) {
        return {
          _id: 'u3',
          telegramLinkingCode: { code: 'OK1234', expiresAt: new Date(Date.now() + 60000) },
        };
      }
      return null;
    };
    User.findOneAndUpdate = async () => ({
      _id: 'u3',
      name: 'Omkar',
      email: 'omkar@example.com',
    });
    await handleIncomingMessage(mockBot, {
      chat: { id: testChat, type: 'private' },
      message_id: 35,
      text: '/link@ByteBudget_ExpenseBot ok1234',
    });
    assert.match(sent[5].text, /Account Linked Successfully/);
    assert.equal(getLinkAttemptState(testChat).count, 0);

    // Duplicate key error (11000)
    User.findOneAndUpdate = async () => {
      const err = new Error('dup key');
      err.code = 11000;
      throw err;
    };
    await handleIncomingMessage(mockBot, {
      chat: { id: testChat, type: 'private' },
      message_id: 36,
      text: '/link OK1234',
    });
    assert.match(sent[6].text, /already linked to another ByteBudget account/);
  } finally {
    clearFailedLinkAttempts(testChat);
    User.findOne = origFindOne;
    User.updateOne = origUpdateOne;
    User.findOneAndUpdate = origFindOneAndUpdate;
  }
});
