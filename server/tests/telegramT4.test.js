const test = require('node:test');
const assert = require('node:assert/strict');

const { resolvePreviousMonthRange } = require('../utils/dateUtils');
const {
  parseCallbackData,
  buildMainMenuKeyboard,
  buildReportsMenuKeyboard,
} = require('../utils/telegramFormat');

const {
  handleIncomingMessage,
  handleCallbackQuery,
  isDuplicateCallback,
  clearProcessedCallbacks,
  createPendingDuplicate,
  clearPendingDuplicates,
  clearRecentTransactionFingerprints,
  PENDING_DUP_TTL_MS,
} = require('../services/telegramBot');

const User = require('../models/User');
const Transaction = require('../models/Transaction');

const MID_DEC_NOW = new Date('2026-12-15T06:00:00.000Z'); // 2026-12-15 11:30 IST
const JAN_NOW = new Date('2026-01-05T06:00:00.000Z'); // 2026-01-05 11:30 IST

function createMockBot() {
  const sent = [];
  const edited = [];
  const answered = [];
  return {
    sent,
    edited,
    answered,
    sendMessage: async (chatId, text, options) => {
      sent.push({ chatId, text, options });
      return { ok: true, message_id: 1000 + sent.length };
    },
    editMessageText: async (text, options) => {
      edited.push({ text, options });
      return { ok: true };
    },
    answerCallbackQuery: async (id, options) => {
      answered.push({ id, options });
      return true;
    },
  };
}

// ─── 1. Allowlist Validation & Previous Month Helper ─────────────────────────

test('parseCallbackData strictly allowlists static actions and 12-hex duplicate tokens', () => {
  assert.deepEqual(parseCallbackData('nav:menu'), { action: 'nav:menu', token: null });
  assert.deepEqual(parseCallbackData('rpt:prev_month'), { action: 'rpt:prev_month', token: null });
  assert.deepEqual(parseCallbackData('tx:dup_confirm:abcdef012345'), {
    action: 'tx:dup_confirm',
    token: 'abcdef012345',
  });
  assert.deepEqual(parseCallbackData('tx:dup_cancel:012345abcdef'), {
    action: 'tx:dup_cancel',
    token: '012345abcdef',
  });

  // Invalid / injected / oversized callback payloads rejected
  assert.equal(parseCallbackData(''), null);
  assert.equal(parseCallbackData(null), null);
  assert.equal(parseCallbackData('nav:delete_all'), null);
  assert.equal(parseCallbackData('nav:balance:userId123'), null);
  assert.equal(parseCallbackData('tx:dup_confirm:short'), null);
  assert.equal(parseCallbackData('tx:dup_confirm:ZZZZZZZZZZZZ'), null);
  assert.equal(parseCallbackData('x'.repeat(65)), null);

  // Every button in menus passes the allowlist
  for (const kb of [buildMainMenuKeyboard(), buildReportsMenuKeyboard()]) {
    for (const row of kb.inline_keyboard) {
      for (const btn of row) {
        assert.ok(parseCallbackData(btn.callback_data), `Invalid callback_data: ${btn.callback_data}`);
        assert.ok(Buffer.byteLength(btn.callback_data, 'utf8') <= 64);
      }
    }
  }
});

test('resolvePreviousMonthRange handles January -> December year rollover cleanly in IST', () => {
  const prevFromJan = resolvePreviousMonthRange(null, JAN_NOW);
  assert.equal(prevFromJan.ok, true);
  assert.equal(prevFromJan.label, 'Dec 2025');
  assert.equal(prevFromJan.dayCount, 31);
  assert.equal(prevFromJan.startUtc.toISOString(), '2025-11-30T18:30:00.000Z');
  assert.equal(prevFromJan.endUtc.toISOString(), '2025-12-31T18:29:59.999Z');

  const prevFromDec = resolvePreviousMonthRange(null, MID_DEC_NOW);
  assert.equal(prevFromDec.ok, true);
  assert.equal(prevFromDec.label, 'Nov 2026');
  assert.equal(prevFromDec.dayCount, 30);
});

// ─── 2. Security, Isolation, Invalid & Duplicate Callbacks ───────────────────

test('handleCallbackQuery enforces private chat, sender match, allowlist, and deduplication', async () => {
  clearProcessedCallbacks();
  const bot = createMockBot();
  let dbLookups = 0;
  const origFindOne = User.findOne;

  try {
    User.findOne = async () => {
      dbLookups += 1;
      return null;
    };

    // Group chat blocked & spinner acknowledged
    await handleCallbackQuery(bot, {
      id: 'cb-group-1',
      from: { id: 10 },
      message: { chat: { id: -500, type: 'group' }, message_id: 1 },
      data: 'nav:balance',
    });
    assert.equal(bot.answered.length, 1);
    assert.match(bot.answered[0].options.text, /private chat/i);
    assert.equal(dbLookups, 0);

    // Mismatched sender ID blocked
    await handleCallbackQuery(bot, {
      id: 'cb-mismatch-1',
      from: { id: 999 },
      message: { chat: { id: 10, type: 'private' }, message_id: 2 },
      data: 'nav:balance',
    });
    assert.equal(bot.answered.length, 2);
    assert.match(bot.answered[1].options.text, /Unauthorized/i);
    assert.equal(dbLookups, 0);

    // Invalid callback data rejected gracefully
    await handleCallbackQuery(bot, {
      id: 'cb-invalid-1',
      from: { id: 10 },
      message: { chat: { id: 10, type: 'private' }, message_id: 3 },
      data: 'evil:payload:123',
    });
    assert.equal(bot.answered.length, 3);
    assert.match(bot.answered[2].options.text, /no longer valid/i);
    assert.equal(dbLookups, 0);

    // Unlinked user cannot access nav:balance
    await handleCallbackQuery(bot, {
      id: 'cb-unlinked-1',
      from: { id: 10 },
      message: { chat: { id: 10, type: 'private' }, message_id: 4 },
      data: 'nav:balance',
    });
    assert.equal(bot.answered.length, 4);
    assert.equal(bot.edited.length, 1);
    assert.match(bot.edited[0].text, /not linked/i);

    // Duplicate callback query ID is skipped cleanly (still answered)
    assert.equal(isDuplicateCallback('cb-dup-99', 1000), false);
    assert.equal(isDuplicateCallback('cb-dup-99', 2000), true);
    const lookupsBeforeDup = dbLookups;
    await handleCallbackQuery(bot, {
      id: 'cb-unlinked-1', // already processed above
      from: { id: 10 },
      message: { chat: { id: 10, type: 'private' }, message_id: 4 },
      data: 'nav:balance',
    });
    assert.equal(dbLookups, lookupsBeforeDup);
    assert.equal(bot.answered.length, 5);
  } finally {
    clearProcessedCallbacks();
    User.findOne = origFindOne;
  }
});

// ─── 3. Interactive Navigation & Edit-In-Place ───────────────────────────────

test('inline navigation edits message in place, never creates transactions, and handles not-modified safely', async () => {
  clearProcessedCallbacks();
  const bot = createMockBot();
  const origFindOne = User.findOne;
  const origTxFind = Transaction.find;
  const origCreate = Transaction.create;

  let txCreated = 0;
  const linkedUser = {
    _id: 'user-t4-nav',
    name: 'Omkar',
    email: 'omkar@example.com',
    preferences: { currency: 'INR', monthlyBudget: 30000, savingsGoal: 10000 },
  };
  const capturedQueries = [];

  try {
    User.findOne = async () => linkedUser;
    Transaction.create = async () => {
      txCreated += 1;
      return {};
    };
    Transaction.find = (query) => {
      capturedQueries.push(query);
      return {
        select: () => ({
          lean: async () => [
            { type: 'income', category: 'Salary', amount: 50000, date: '2026-12-10T00:00:00.000Z' },
            { type: 'expense', category: 'Food & Dining', amount: 2500, budgetCategory: 'Need', date: '2026-12-10T00:00:00.000Z' },
          ],
        }),
        sort: () => ({
          limit: () => ({
            lean: async () => [
              { type: 'expense', category: 'Food & Dining', amount: 2500, description: 'Lunch', date: '2026-12-10T00:00:00.000Z' },
            ],
          }),
        }),
      };
    };

    // /menu opens main menu with inline keyboard
    await handleIncomingMessage(
      bot,
      { chat: { id: 500, type: 'private' }, message_id: 1, text: '/menu' },
      { now: MID_DEC_NOW }
    );
    assert.equal(bot.sent.length, 1);
    assert.match(bot.sent[0].text, /ByteBudget Menu/);
    assert.ok(bot.sent[0].options.reply_markup.inline_keyboard.length > 0);

    // Tap through menu & report actions (all edit in place, zero new sendMessage calls!)
    const navActions = [
      'nav:balance',
      'nav:recent',
      'nav:reports',
      'rpt:today',
      'rpt:yesterday',
      'rpt:month',
      'rpt:prev_month',
      'rpt:top',
      'rpt:custom_date',
      'rpt:custom_range',
      'nav:budget',
      'nav:help',
      'nav:menu',
    ];

    for (let i = 0; i < navActions.length; i++) {
      await handleCallbackQuery(
        bot,
        {
          id: `cb-nav-${i}`,
          from: { id: 500 },
          message: { chat: { id: 500, type: 'private' }, message_id: 1001 },
          data: navActions[i],
        },
        { now: MID_DEC_NOW }
      );
    }

    assert.equal(bot.sent.length, 1); // no message spam!
    assert.equal(bot.edited.length, navActions.length);
    assert.equal(txCreated, 0); // navigation never creates transactions!
    for (const q of capturedQueries) {
      assert.equal(q.user, 'user-t4-nav'); // strictly user-isolated
    }
    assert.match(bot.edited[6].text, /Nov 2026/); // rpt:prev_month
    assert.match(bot.edited[8].text, /\/date 15-12-2026/); // custom date prompt
    assert.match(bot.edited[9].text, /\/report 01-12-2026 30-12-2026/); // custom range prompt

    // "message is not modified" does not fall back to sendMessage
    bot.editMessageText = async () => {
      throw new Error('ETELEGRAM: 400 Bad Request: message is not modified');
    };
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-not-modified',
        from: { id: 500 },
        message: { chat: { id: 500, type: 'private' }, message_id: 1001 },
        data: 'nav:menu',
      },
      { now: MID_DEC_NOW }
    );
    assert.equal(bot.sent.length, 1);
  } finally {
    clearProcessedCallbacks();
    User.findOne = origFindOne;
    Transaction.find = origTxFind;
    Transaction.create = origCreate;
  }
});

// ─── 4. Duplicate Transaction Confirmation Buttons (Single-Use & Isolated) ───

test('duplicate confirmation buttons save once, block replay/expiry/wrong user, and support cancel', async () => {
  clearProcessedCallbacks();
  clearPendingDuplicates();
  clearRecentTransactionFingerprints();
  const bot = createMockBot();
  const origFindOne = User.findOne;
  const origCreate = Transaction.create;

  const saved = [];
  let activeUser = {
    _id: 'user-dup-owner',
    name: 'Omkar',
    email: 'omkar@example.com',
    preferences: { currency: 'INR' },
  };

  try {
    User.findOne = async () => activeUser;
    Transaction.create = async (doc) => {
      saved.push(doc);
      return doc;
    };

    // 1. Trigger a duplicate via NL messages -> second reply carries Save Anyway / Cancel buttons
    await handleIncomingMessage(
      bot,
      { chat: { id: 700, type: 'private' }, message_id: 10, text: 'Spent 150 on lunch' },
      { now: MID_DEC_NOW }
    );
    await handleIncomingMessage(
      bot,
      { chat: { id: 700, type: 'private' }, message_id: 11, text: 'Spent 150 on lunch' },
      { now: new Date(MID_DEC_NOW.getTime() + 5000) }
    );
    assert.equal(saved.length, 1);
    const dupMarkup = bot.sent[1].options.reply_markup;
    const confirmData = dupMarkup.inline_keyboard[0][0].callback_data;
    const cancelData = dupMarkup.inline_keyboard[0][1].callback_data;
    assert.match(confirmData, /^tx:dup_confirm:[a-f0-9]{12}$/);
    assert.match(cancelData, /^tx:dup_cancel:[a-f0-9]{12}$/);

    // 2. Tap Save Anyway -> creates second entry
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-confirm-1',
        from: { id: 700 },
        message: { chat: { id: 700, type: 'private' }, message_id: 1002 },
        data: confirmData,
      },
      { now: new Date(MID_DEC_NOW.getTime() + 6000) }
    );
    assert.equal(saved.length, 2);
    assert.match(bot.edited[0].text, /Transaction added successfully/);

    // 3. Replaying the same token (different callback_query ID) is rejected!
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-confirm-replay',
        from: { id: 700 },
        message: { chat: { id: 700, type: 'private' }, message_id: 1002 },
        data: confirmData,
      },
      { now: new Date(MID_DEC_NOW.getTime() + 7000) }
    );
    assert.equal(saved.length, 2);
    assert.match(bot.edited[1].text, /expired or was already handled/i);

    // 4. Cancel button does not save
    const cancelToken = createPendingDuplicate(
      700,
      'user-dup-owner',
      { type: 'expense', amount: 90, category: 'Food & Dining', description: 'Tea', dateKey: '2026-12-15', date: MID_DEC_NOW },
      MID_DEC_NOW.getTime()
    );
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-cancel-1',
        from: { id: 700 },
        message: { chat: { id: 700, type: 'private' }, message_id: 1003 },
        data: `tx:dup_cancel:${cancelToken}`,
      },
      { now: new Date(MID_DEC_NOW.getTime() + 1000) }
    );
    assert.equal(saved.length, 2);
    assert.match(bot.edited[2].text, /Cancelled/);

    // 5. Expired token rejected
    const expiredToken = createPendingDuplicate(
      700,
      'user-dup-owner',
      { type: 'expense', amount: 90, category: 'Food & Dining', description: 'Coffee', dateKey: '2026-12-15', date: MID_DEC_NOW },
      MID_DEC_NOW.getTime()
    );
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-expired-1',
        from: { id: 700 },
        message: { chat: { id: 700, type: 'private' }, message_id: 1004 },
        data: `tx:dup_confirm:${expiredToken}`,
      },
      { now: new Date(MID_DEC_NOW.getTime() + PENDING_DUP_TTL_MS + 1000) }
    );
    assert.equal(saved.length, 2);
    assert.match(bot.edited[3].text, /expired or was already handled/i);

    // 6. Wrong user cannot consume another user's token
    const otherUserToken = createPendingDuplicate(
      700,
      'user-dup-owner',
      { type: 'expense', amount: 90, category: 'Food & Dining', description: 'Snack', dateKey: '2026-12-15', date: MID_DEC_NOW },
      MID_DEC_NOW.getTime()
    );
    activeUser = {
      _id: 'user-other-account',
      name: 'Other',
      email: 'other@example.com',
      preferences: { currency: 'INR' },
    };
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-wrong-user-1',
        from: { id: 700 },
        message: { chat: { id: 700, type: 'private' }, message_id: 1005 },
        data: `tx:dup_confirm:${otherUserToken}`,
      },
      { now: new Date(MID_DEC_NOW.getTime() + 1000) }
    );
    assert.equal(saved.length, 2);
    assert.match(bot.edited[4].text, /expired or was already handled/i);
  } finally {
    clearProcessedCallbacks();
    clearPendingDuplicates();
    clearRecentTransactionFingerprints();
    User.findOne = origFindOne;
    Transaction.create = origCreate;
  }
});

test('T4 review regressions: fail-closed sender ID, edit fallback, concurrent dup confirm, and /start /menu keyboards', async () => {
  clearProcessedCallbacks();
  clearPendingDuplicates();
  clearRecentTransactionFingerprints();
  const bot = createMockBot();
  const origFindOne = User.findOne;
  const origCreate = Transaction.create;

  try {
    let findCalls = 0;
    User.findOne = async () => {
      findCalls += 1;
      return {
        _id: 'user-t4-edge',
        name: 'Omkar',
        email: 'omkar@example.com',
        preferences: { currency: 'INR' },
      };
    };

    // Missing from.id must fail closed (no DB lookup)
    await handleCallbackQuery(bot, {
      id: 'cb-no-from-1',
      message: { chat: { id: 800, type: 'private' }, message_id: 1 },
      data: 'nav:balance',
    });
    assert.match(bot.answered[0].options.text, /Unauthorized/i);
    assert.equal(findCalls, 0);

    // Missing message.chat handled gracefully
    await handleCallbackQuery(bot, { id: 'cb-no-chat-1', data: 'nav:balance' });
    assert.match(bot.answered[1].options.text, /Invalid action/i);

    // /menu extra returns usage hint without DB query
    await handleIncomingMessage(
      bot,
      { chat: { id: 800, type: 'private' }, message_id: 10, text: '/menu extra' },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.sent[0].text, /Usage:/);
    assert.equal(findCalls, 0);

    // /start linked attaches main menu keyboard
    await handleIncomingMessage(
      bot,
      { chat: { id: 800, type: 'private' }, message_id: 11, text: '/start' },
      { now: MID_DEC_NOW }
    );
    assert.ok(bot.sent[1].options.reply_markup.inline_keyboard.length > 0);

    // Non-"not modified" edit error falls back to sendMessage
    bot.editMessageText = async () => {
      throw new Error('message to edit not found');
    };
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-fallback-1',
        from: { id: 800 },
        message: { chat: { id: 800, type: 'private' }, message_id: 99 },
        data: 'nav:help',
      },
      { now: MID_DEC_NOW }
    );
    assert.equal(bot.sent.length, 3);
    assert.match(bot.sent[2].text, /ByteBudget Bot Help/);

    // Concurrent double-tap of tx:dup_confirm with distinct callback IDs writes exactly once
    const raceToken = createPendingDuplicate(
      800,
      'user-t4-edge',
      { type: 'expense', amount: 120, category: 'Food & Dining', description: 'Chai', dateKey: '2026-12-15', date: MID_DEC_NOW },
      MID_DEC_NOW.getTime()
    );
    let writes = 0;
    Transaction.create = async (doc) => {
      writes += 1;
      await new Promise((r) => setTimeout(r, 10));
      return doc;
    };
    await Promise.all([
      handleCallbackQuery(
        bot,
        { id: 'cb-race-1', from: { id: 800 }, message: { chat: { id: 800, type: 'private' }, message_id: 50 }, data: `tx:dup_confirm:${raceToken}` },
        { now: MID_DEC_NOW }
      ),
      handleCallbackQuery(
        bot,
        { id: 'cb-race-2', from: { id: 800 }, message: { chat: { id: 800, type: 'private' }, message_id: 50 }, data: `tx:dup_confirm:${raceToken}` },
        { now: MID_DEC_NOW }
      ),
    ]);
    assert.equal(writes, 1);

    // DB failure inside tx:dup_confirm consumes token and replies safely
    const failToken = createPendingDuplicate(
      800,
      'user-t4-edge',
      { type: 'expense', amount: 200, category: 'Food & Dining', description: 'Pizza', dateKey: '2026-12-15', date: MID_DEC_NOW },
      MID_DEC_NOW.getTime()
    );
    Transaction.create = async () => {
      throw new Error('DB down');
    };
    await handleCallbackQuery(
      bot,
      { id: 'cb-fail-1', from: { id: 800 }, message: { chat: { id: 800, type: 'private' }, message_id: 51 }, data: `tx:dup_confirm:${failToken}` },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.sent[bot.sent.length - 1].text, /Failed to record transaction/i);
    // Token cannot be replayed after failure
    await handleCallbackQuery(
      bot,
      { id: 'cb-fail-2', from: { id: 800 }, message: { chat: { id: 800, type: 'private' }, message_id: 51 }, data: `tx:dup_confirm:${failToken}` },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.sent[bot.sent.length - 1].text, /expired or was already handled/i);
  } finally {
    clearProcessedCallbacks();
    clearPendingDuplicates();
    clearRecentTransactionFingerprints();
    User.findOne = origFindOne;
    Transaction.create = origCreate;
  }
});
