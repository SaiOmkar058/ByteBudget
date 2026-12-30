const test = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');

const {
  shouldStartTelegramPolling,
  startTelegramBot,
  stopTelegramBot,
  detachBotListeners,
  isDuplicateMessage,
  isDuplicateCallback,
  createPendingDuplicate,
  recordTransactionFingerprint,
  recordFailedLinkAttempt,
  clearAllTransientState,
  getTransientStateSizes,
  DEDUP_TTL_MS,
  DEDUP_MAX_ENTRIES,
  CALLBACK_DEDUP_MAX_ENTRIES,
  DUPLICATE_TX_MAX_ENTRIES,
  PENDING_DUP_MAX_ENTRIES,
  LINK_RATE_MAX_ENTRIES,
  sanitizeTelegramText,
  handleIncomingMessage,
  handleCallbackQuery,
} = require('../services/telegramBot');

const User = require('../models/User');
const Transaction = require('../models/Transaction');

const MID_DEC_NOW = new Date('2026-12-15T06:00:00.000Z'); // 2026-12-15 11:30 IST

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
      return { ok: true, message_id: 2000 + sent.length };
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

// ─── 1. Polling Guard & Lifecycle Safety ─────────────────────────────────────

test('shouldStartTelegramPolling enforces ENABLE_TELEGRAM_BOT and NODE_ENV rules without live polling', async () => {
  // Missing or blank token
  assert.equal(shouldStartTelegramPolling({}).allowed, false);
  assert.equal(shouldStartTelegramPolling({}).code, 'MISSING_TOKEN');
  assert.equal(shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: '   ' }).code, 'MISSING_TOKEN');

  // Non-production requires explicit ENABLE_TELEGRAM_BOT=true
  assert.equal(
    shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: 'fake', NODE_ENV: 'development' }).code,
    'NON_PROD_GUARD'
  );
  assert.equal(
    shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: 'fake', NODE_ENV: 'test' }).code,
    'NON_PROD_GUARD'
  );
  assert.equal(
    shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: 'fake', NODE_ENV: 'development', ENABLE_TELEGRAM_BOT: 'yes' }).code,
    'NON_PROD_GUARD'
  );
  assert.equal(
    shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: 'fake', NODE_ENV: 'development', ENABLE_TELEGRAM_BOT: 'true' }).allowed,
    true
  );
  assert.equal(
    shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: 'fake', NODE_ENV: 'development', ENABLE_TELEGRAM_BOT: 'false' }).code,
    'EXPLICITLY_DISABLED'
  );

  // Production defaults ON unless explicitly disabled
  assert.equal(
    shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: 'fake', NODE_ENV: 'production' }).allowed,
    true
  );
  assert.equal(
    shouldStartTelegramPolling({ TELEGRAM_BOT_TOKEN: 'fake', NODE_ENV: 'production', ENABLE_TELEGRAM_BOT: 'FALSE' }).code,
    'EXPLICITLY_DISABLED'
  );

  // Verify startTelegramBot refuses when disabled & stopTelegramBot is a safe no-op
  const prevNodeEnv = process.env.NODE_ENV;
  const prevEnable = process.env.ENABLE_TELEGRAM_BOT;
  const prevToken = process.env.TELEGRAM_BOT_TOKEN;
  try {
    process.env.NODE_ENV = 'test';
    process.env.ENABLE_TELEGRAM_BOT = 'false';
    process.env.TELEGRAM_BOT_TOKEN = 'fake-test-token';
    assert.equal(startTelegramBot(), null);
    await stopTelegramBot(); // idempotent no-op
  } finally {
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    if (prevEnable === undefined) delete process.env.ENABLE_TELEGRAM_BOT;
    else process.env.ENABLE_TELEGRAM_BOT = prevEnable;
    if (prevToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = prevToken;
  }
});

test('detachBotListeners and clearAllTransientState remove all listeners and cached entries', () => {
  const emitter = new EventEmitter();
  for (const evt of ['polling_error', 'error', 'message', 'callback_query']) {
    emitter.on(evt, () => {});
  }
  detachBotListeners(emitter);
  for (const evt of ['polling_error', 'error', 'message', 'callback_query']) {
    assert.equal(emitter.listenerCount(evt), 0);
  }

  // Populate every cache then clear
  isDuplicateMessage('c1', 1, 1000);
  isDuplicateCallback('cb1', 1000);
  createPendingDuplicate('c1', 'u1', { amount: 10 }, 1000);
  recordTransactionFingerprint('u1', { type: 'expense', amount: 10, dateKey: '2026-12-15', description: 'x' }, 1000);
  recordFailedLinkAttempt('c1', 1000);

  clearAllTransientState();
  assert.deepEqual(getTransientStateSizes(), {
    processedMessages: 0,
    processedCallbacks: 0,
    pendingDuplicateTransactions: 0,
    recentTransactionFingerprints: 0,
    inFlightTransactionFingerprints: 0,
    failedLinkAttempts: 0,
  });
});

// ─── 2. Bounded In-Memory Collections & TTL Expiry ───────────────────────────

test('all in-memory caches enforce TTL expiry and hard upper bounds under burst load', () => {
  clearAllTransientState();
  const t0 = 1_700_000_000_000;

  // Message dedup TTL expiry check
  assert.equal(isDuplicateMessage('ttl-chat', 1, t0), false);
  assert.equal(isDuplicateMessage('ttl-chat', 1, t0 + 1000), true);
  assert.equal(isDuplicateMessage('ttl-chat', 1, t0 + DEDUP_TTL_MS + 1), false);

  // Burst inserts exceeding every map's max cap
  for (let i = 0; i < DEDUP_MAX_ENTRIES + 250; i++) {
    isDuplicateMessage('burst-m', i + 1, t0);
  }
  for (let i = 0; i < CALLBACK_DEDUP_MAX_ENTRIES + 250; i++) {
    isDuplicateCallback(`burst-cb-${i}`, t0);
  }
  for (let i = 0; i < DUPLICATE_TX_MAX_ENTRIES + 150; i++) {
    recordTransactionFingerprint(`u-${i}`, { type: 'expense', amount: i + 1, dateKey: '2026-12-15', description: `d${i}` }, t0);
  }
  for (let i = 0; i < PENDING_DUP_MAX_ENTRIES + 40; i++) {
    createPendingDuplicate('c', `u-${i}`, { amount: i + 1 }, t0);
  }
  for (let i = 0; i < LINK_RATE_MAX_ENTRIES + 100; i++) {
    recordFailedLinkAttempt(`chat-${i}`, t0);
  }

  const sizes = getTransientStateSizes();
  assert.ok(sizes.processedMessages <= DEDUP_MAX_ENTRIES);
  assert.ok(sizes.processedCallbacks <= CALLBACK_DEDUP_MAX_ENTRIES);
  assert.ok(sizes.recentTransactionFingerprints <= DUPLICATE_TX_MAX_ENTRIES);
  assert.ok(sizes.pendingDuplicateTransactions <= PENDING_DUP_MAX_ENTRIES);
  assert.ok(sizes.failedLinkAttempts <= LINK_RATE_MAX_ENTRIES);

  clearAllTransientState();
});

// ─── 3. Sanitization & Token Safety ──────────────────────────────────────────

test('sanitizeTelegramText redacts raw, URL-encoded, and /bot tokens, strips control chars, and caps length', () => {
  const token = '987654:ABC+DEF/GHI=JKL';
  const encoded = encodeURIComponent(token);
  const raw = `Error calling https://api.telegram.org/bot${token}/sendMessage (${encoded})\n\t${'Z'.repeat(400)}`;
  const safe = sanitizeTelegramText(raw, token);

  assert.doesNotMatch(safe, /ABC\+DEF/);
  assert.doesNotMatch(safe, /ABC%2BDEF/);
  assert.doesNotMatch(safe, /[\r\n\t]/);
  assert.ok(safe.length <= 303);
  assert.ok(safe.endsWith('...'));
  assert.equal(sanitizeTelegramText({ bad: true }, token), '');
});

// ─── 4. Authorization, Cross-User Isolation & Error Resilience ───────────────

test('unlinked users cannot access any financial command, NL logging, or financial callback', async () => {
  clearAllTransientState();
  const bot = createMockBot();
  const origFindOne = User.findOne;
  const origTxFind = Transaction.find;
  const origCreate = Transaction.create;

  let txQueries = 0;
  let txCreates = 0;

  try {
    User.findOne = async () => null;
    Transaction.find = () => {
      txQueries += 1;
      throw new Error('Should never query transactions for unlinked user');
    };
    Transaction.create = async () => {
      txCreates += 1;
      throw new Error('Should never create transaction for unlinked user');
    };

    const commands = [
      '/balance',
      '/recent',
      '/menu',
      '/today',
      '/yesterday',
      '/date 15-12-2026',
      '/report 01-12-2026 15-12-2026',
      '/month',
      '/month 12-2026',
      '/budget',
      '/top',
      'Spent 150 on lunch',
    ];

    for (let i = 0; i < commands.length; i++) {
      await handleIncomingMessage(
        bot,
        { chat: { id: 1234, type: 'private' }, message_id: i + 1, text: commands[i] },
        { now: MID_DEC_NOW }
      );
      assert.match(bot.sent[i].text, /not linked/i, `Expected link-required for "${commands[i]}"`);
    }

    for (const [idx, cb] of ['nav:menu', 'nav:balance', 'nav:recent', 'nav:reports', 'nav:budget', 'rpt:today', 'rpt:prev_month'].entries()) {
      await handleCallbackQuery(
        bot,
        { id: `cb-unauth-${idx}`, from: { id: 1234 }, message: { chat: { id: 1234, type: 'private' }, message_id: 50 }, data: cb },
        { now: MID_DEC_NOW }
      );
      assert.match(bot.edited[idx].text, /not linked/i);
    }

    // Callback injection attempting to pass userId is rejected before DB access
    await handleCallbackQuery(
      bot,
      {
        id: 'cb-inject-1',
        from: { id: 1234 },
        message: { chat: { id: 1234, type: 'private' }, message_id: 51 },
        data: 'tx:dup_confirm:abcdef012345:user999',
      },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.answered[bot.answered.length - 1].options.text, /no longer valid/i);

    assert.equal(txQueries, 0);
    assert.equal(txCreates, 0);
  } finally {
    clearAllTransientState();
    User.findOne = origFindOne;
    Transaction.find = origTxFind;
    Transaction.create = origCreate;
  }
});

test('DB errors and answerCallbackQuery failures never produce misleading success messages or leak details', async () => {
  clearAllTransientState();
  const bot = createMockBot();
  const secretToken = '111222:SUPER_SECRET_BOT_TOKEN';
  const origToken = process.env.TELEGRAM_BOT_TOKEN;
  const origFindOne = User.findOne;
  const origTxFind = Transaction.find;
  const origCreate = Transaction.create;

  try {
    process.env.TELEGRAM_BOT_TOKEN = secretToken;
    User.findOne = async () => ({
      _id: 'user-err-1',
      name: 'ErrUser',
      email: 'err@example.com',
      preferences: { currency: 'INR' },
    });
    Transaction.find = () => {
      throw new Error(`Mongo crash near /bot${secretToken}/secret`);
    };
    Transaction.create = async () => {
      throw new Error(`Write crash ${secretToken}`);
    };
    // Simulate Telegram failing to answerCallbackQuery
    bot.answerCallbackQuery = async () => {
      throw new Error('query is too old');
    };

    await handleCallbackQuery(
      bot,
      { id: 'cb-err-bal', from: { id: 777 }, message: { chat: { id: 777, type: 'private' }, message_id: 10 }, data: 'nav:balance' },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.edited[0].text, /Could not retrieve balance/i);
    assert.doesNotMatch(bot.edited[0].text, /SUPER_SECRET_BOT_TOKEN/);
    assert.ok(bot.edited[0].options.reply_markup.inline_keyboard.length > 0);

    await handleCallbackQuery(
      bot,
      { id: 'cb-err-rpt', from: { id: 777 }, message: { chat: { id: 777, type: 'private' }, message_id: 11 }, data: 'rpt:prev_month' },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.edited[1].text, /Could not generate report/i);
    assert.doesNotMatch(bot.edited[1].text, /\/prev_month/);
    assert.ok(bot.edited[1].options.reply_markup.inline_keyboard.length > 0);

    await handleIncomingMessage(
      bot,
      { chat: { id: 777, type: 'private' }, message_id: 99, text: 'Spent 150 on lunch' },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.sent[0].text, /Failed to record transaction/i);
    assert.doesNotMatch(bot.sent[0].text, /SUPER_SECRET_BOT_TOKEN/);
    assert.doesNotMatch(bot.sent[0].text, /added successfully/i);
  } finally {
    clearAllTransientState();
    if (origToken === undefined) delete process.env.TELEGRAM_BOT_TOKEN;
    else process.env.TELEGRAM_BOT_TOKEN = origToken;
    User.findOne = origFindOne;
    Transaction.find = origTxFind;
    Transaction.create = origCreate;
  }
});

test('two linked users stay completely isolated across balance, reports, and duplicate tokens', async () => {
  clearAllTransientState();
  const bot = createMockBot();
  const origFindOne = User.findOne;
  const origTxFind = Transaction.find;

  const usersByChat = {
    1001: { _id: 'user-alpha', name: 'Alpha', email: 'alpha@example.com', preferences: { currency: 'INR' } },
    1002: { _id: 'user-beta', name: 'Beta', email: 'beta@example.com', preferences: { currency: 'USD' } },
  };
  const txByUser = {
    'user-alpha': [{ type: 'income', category: 'Salary', amount: 90000, date: '2026-12-10T00:00:00.000Z' }],
    'user-beta': [{ type: 'income', category: 'Freelance', amount: 500, date: '2026-12-10T00:00:00.000Z' }],
  };

  try {
    User.findOne = async (q) => usersByChat[q.telegramChatId] || null;
    Transaction.find = (q) => ({
      select: () => ({
        lean: async () => txByUser[q.user] || [],
      }),
    });

    await handleIncomingMessage(
      bot,
      { chat: { id: 1001, type: 'private' }, message_id: 1, text: '/balance' },
      { now: MID_DEC_NOW }
    );
    await handleIncomingMessage(
      bot,
      { chat: { id: 1002, type: 'private' }, message_id: 2, text: '/balance' },
      { now: MID_DEC_NOW }
    );

    assert.match(bot.sent[0].text, /₹90,000/);
    assert.doesNotMatch(bot.sent[0].text, /\$500/);
    assert.match(bot.sent[1].text, /\$500/);
    assert.doesNotMatch(bot.sent[1].text, /₹90,000/);

    // Alpha's pending duplicate token cannot be consumed by Beta
    const alphaToken = createPendingDuplicate(
      1001,
      'user-alpha',
      { type: 'expense', amount: 99, category: 'Food & Dining', description: 'Snack', dateKey: '2026-12-15', date: MID_DEC_NOW },
      MID_DEC_NOW.getTime()
    );
    await handleCallbackQuery(
      bot,
      { id: 'cb-beta-steal', from: { id: 1002 }, message: { chat: { id: 1002, type: 'private' }, message_id: 10 }, data: `tx:dup_confirm:${alphaToken}` },
      { now: MID_DEC_NOW }
    );
    assert.match(bot.edited[0].text, /expired or was already handled/i);
  } finally {
    clearAllTransientState();
    User.findOne = origFindOne;
    Transaction.find = origTxFind;
  }
});
