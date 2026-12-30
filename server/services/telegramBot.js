/**
 * ByteBudget Telegram Bot Service
 *
 * Implements Telegram long polling for ByteBudget:
 * - Single-instance polling guard (ENABLE_TELEGRAM_BOT + NODE_ENV).
 * - Secure single-use account linking via 5-minute cryptographic codes.
 * - Private-chat restriction for linking and financial commands.
 * - Consistent /command@BotName handling and unknown-command replies.
 * - Safe HTML formatting with escaping for all dynamic values.
 * - Shared financeService reuse, user currency, and centralized IST timezone.
 * - Graceful shutdown and sanitized diagnostic error logging.
 */

const crypto = require('crypto');
const TelegramBot = require('node-telegram-bot-api');
const User = require('../models/User');
const Transaction = require('../models/Transaction');
const { parseTelegramMessage } = require('./telegramParser');
const {
  getBalanceSummary,
  getRecentTransactions,
  getPeriodSummary,
  getMonthlyBudgetSummary,
  getTopCategories,
} = require('./financeService');
const {
  resolveTodayRange,
  resolveYesterdayRange,
  resolveSingleDateRange,
  resolveCustomDateRange,
  resolveMonthRange,
  resolvePreviousMonthRange,
} = require('../utils/dateUtils');
const {
  escapeHtml,
  truncateText,
  isPrivateChat,
  parseCommand,
  isCommandForBot,
  parseCallbackData,
  buildLinkRequiredMessage,
  buildPrivateChatOnlyMessage,
  buildStartLinkedMessage,
  buildStartUnlinkedMessage,
  buildHelpMessage,
  buildUnknownCommandMessage,
  buildBalanceMessage,
  buildRecentTransactionsMessage,
  buildTransactionConfirmationMessage,
  buildPeriodReportMessage,
  buildBudgetMessage,
  buildTopCategoriesMessage,
  buildMainMenuMessage,
  buildReportsMenuMessage,
  buildCustomDatePromptMessage,
  buildCustomRangePromptMessage,
  buildMainMenuKeyboard,
  buildReportsMenuKeyboard,
  buildSummaryKeyboard,
  buildReportResultKeyboard,
  buildBackToMenuKeyboard,
  buildBackToReportsKeyboard,
  buildDuplicateConfirmKeyboard,
} = require('../utils/telegramFormat');

const DEFAULT_BOT_USERNAME = 'ByteBudget_ExpenseBot';
const DEDUP_TTL_MS = 10 * 60 * 1000;
const DEDUP_PRUNE_THRESHOLD = 2000;
const DEDUP_MAX_ENTRIES = 5000;
const CALLBACK_DEDUP_TTL_MS = 2 * 60 * 1000;
const CALLBACK_DEDUP_PRUNE_THRESHOLD = 2000;
const CALLBACK_DEDUP_MAX_ENTRIES = 5000;
const PENDING_DUP_TTL_MS = 2 * 60 * 1000;
const PENDING_DUP_MAX_ENTRIES = 200;
const DUPLICATE_TX_WINDOW_MS = 60 * 1000;
const DUPLICATE_TX_PRUNE_THRESHOLD = 1000;
const DUPLICATE_TX_MAX_ENTRIES = 2000;
const LINK_MAX_ATTEMPTS = 5;
const LINK_WINDOW_MS = 5 * 60 * 1000;
const LINK_RATE_PRUNE_THRESHOLD = 500;
const LINK_RATE_MAX_ENTRIES = 1000;

let botInstance = null;
let isPollingActive = false;
let stopPromise = null;
let activeBotUsername = DEFAULT_BOT_USERNAME;

// Duplicate protection: track message identifiers for 10 minutes
const processedMessages = new Map();

// Duplicate callback protection: track callback_query IDs for 2 minutes
const processedCallbacks = new Map();

// Short-lived server-side pending confirmations for semantic duplicate alerts
const pendingDuplicateTransactions = new Map();

// Short-window semantic duplicate protection (in-memory; no schema changes)
const recentTransactionFingerprints = new Map();
const inFlightTransactionFingerprints = new Set();

// Per-chat invalid /link attempt tracking
const failedLinkAttempts = new Map();

function buildTransactionFingerprint(userId, parseResult) {
  const normDesc = String(parseResult?.description || parseResult?.category || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const amountKey = Number(parseResult?.amount || 0).toFixed(2);
  const dateKey = parseResult?.dateKey || '';
  return `${String(userId)}:${parseResult?.type}:${amountKey}:${dateKey}:${normDesc}`;
}

function isSemanticDuplicateTransaction(userId, parseResult, nowMs = Date.now()) {
  const fp = buildTransactionFingerprint(userId, parseResult);
  const seenAt = recentTransactionFingerprints.get(fp);
  return seenAt !== undefined && nowMs - seenAt <= DUPLICATE_TX_WINDOW_MS;
}

function pruneExpiredEntries(map, maxAgeMs, nowMs, getTimestamp) {
  for (const [key, value] of map.entries()) {
    if (nowMs - getTimestamp(value) > maxAgeMs) {
      map.delete(key);
    }
  }
}

function enforceMapMaxSize(map, maxEntries) {
  while (map.size > maxEntries) {
    const oldestKey = map.keys().next().value;
    if (oldestKey === undefined) break;
    map.delete(oldestKey);
  }
}

function recordTransactionFingerprint(userId, parseResult, nowMs = Date.now()) {
  const fp = buildTransactionFingerprint(userId, parseResult);
  recentTransactionFingerprints.set(fp, nowMs);

  if (recentTransactionFingerprints.size > DUPLICATE_TX_PRUNE_THRESHOLD) {
    pruneExpiredEntries(recentTransactionFingerprints, DUPLICATE_TX_WINDOW_MS, nowMs, (t) => t);
    enforceMapMaxSize(recentTransactionFingerprints, DUPLICATE_TX_MAX_ENTRIES);
  }
}

function clearRecentTransactionFingerprints() {
  recentTransactionFingerprints.clear();
  inFlightTransactionFingerprints.clear();
}

function isDuplicateCallback(callbackId, nowMs = Date.now()) {
  if (!callbackId) return false;
  const key = String(callbackId);
  const seenAt = processedCallbacks.get(key);
  if (seenAt !== undefined && nowMs - seenAt <= CALLBACK_DEDUP_TTL_MS) {
    return true;
  }
  processedCallbacks.set(key, nowMs);

  if (processedCallbacks.size > CALLBACK_DEDUP_PRUNE_THRESHOLD) {
    pruneExpiredEntries(processedCallbacks, CALLBACK_DEDUP_TTL_MS, nowMs, (t) => t);
    enforceMapMaxSize(processedCallbacks, CALLBACK_DEDUP_MAX_ENTRIES);
  }
  return false;
}

function clearProcessedCallbacks() {
  processedCallbacks.clear();
}

function createPendingDuplicate(chatId, userId, parseResult, nowMs = Date.now()) {
  pruneExpiredEntries(pendingDuplicateTransactions, PENDING_DUP_TTL_MS, nowMs, (entry) => entry.createdAt);
  enforceMapMaxSize(pendingDuplicateTransactions, PENDING_DUP_MAX_ENTRIES - 1);

  const token = crypto.randomBytes(6).toString('hex');
  pendingDuplicateTransactions.set(token, {
    chatId: String(chatId),
    userId: String(userId),
    parseResult: { ...parseResult },
    createdAt: nowMs,
  });
  return token;
}

function clearPendingDuplicates() {
  pendingDuplicateTransactions.clear();
}

function isDuplicateMessage(chatId, messageId, nowMs = Date.now()) {
  if (!messageId) return false;
  const key = `${chatId}:${messageId}`;
  const seenAt = processedMessages.get(key);
  if (seenAt !== undefined && nowMs - seenAt <= DEDUP_TTL_MS) {
    return true;
  }
  processedMessages.set(key, nowMs);

  // Periodic pruning + hard cap for records older than 10 minutes
  if (processedMessages.size > DEDUP_PRUNE_THRESHOLD) {
    pruneExpiredEntries(processedMessages, DEDUP_TTL_MS, nowMs, (t) => t);
    enforceMapMaxSize(processedMessages, DEDUP_MAX_ENTRIES);
  }
  return false;
}

function clearProcessedMessages() {
  processedMessages.clear();
}

function clearAllTransientState() {
  clearProcessedMessages();
  clearProcessedCallbacks();
  clearPendingDuplicates();
  clearRecentTransactionFingerprints();
  failedLinkAttempts.clear();
}

function getTransientStateSizes() {
  return {
    processedMessages: processedMessages.size,
    processedCallbacks: processedCallbacks.size,
    pendingDuplicateTransactions: pendingDuplicateTransactions.size,
    recentTransactionFingerprints: recentTransactionFingerprints.size,
    inFlightTransactionFingerprints: inFlightTransactionFingerprints.size,
    failedLinkAttempts: failedLinkAttempts.size,
  };
}

function getLinkAttemptState(chatId, now = Date.now()) {
  const key = String(chatId);
  const entry = failedLinkAttempts.get(key);
  if (!entry || now - entry.windowStart > LINK_WINDOW_MS) {
    return { count: 0, windowStart: now, isLimited: false };
  }
  return {
    count: entry.count,
    windowStart: entry.windowStart,
    isLimited: entry.count >= LINK_MAX_ATTEMPTS,
  };
}

function recordFailedLinkAttempt(chatId, now = Date.now()) {
  const key = String(chatId);
  const state = getLinkAttemptState(key, now);
  failedLinkAttempts.set(key, {
    count: state.count + 1,
    windowStart: state.windowStart,
  });

  if (failedLinkAttempts.size > LINK_RATE_PRUNE_THRESHOLD) {
    pruneExpiredEntries(failedLinkAttempts, LINK_WINDOW_MS, now, (entry) => entry.windowStart);
    enforceMapMaxSize(failedLinkAttempts, LINK_RATE_MAX_ENTRIES);
  }
}

function clearFailedLinkAttempts(chatId) {
  failedLinkAttempts.delete(String(chatId));
}

/**
 * Find ByteBudget user linked to a Telegram numeric chat/user ID
 */
async function findLinkedUser(telegramId) {
  if (!telegramId) return null;
  return await User.findOne({ telegramChatId: String(telegramId) });
}

/**
 * Redact bot token and /bot<TOKEN> URL segments from diagnostic log messages.
 */
function sanitizeTelegramText(value, token) {
  let text = typeof value === 'string' ? value : '';
  if (token && typeof token === 'string') {
    const trimmed = token.trim();
    if (trimmed) {
      text = text.split(token).join('[REDACTED_TOKEN]');
      text = text.split(trimmed).join('[REDACTED_TOKEN]');
      text = text.split(encodeURIComponent(trimmed)).join('[REDACTED_TOKEN]');
    }
  }
  text = text
    .replace(/\/bot[^/\s?#]+/gi, '/bot[REDACTED]')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[^\x20-\x7E]/g, '')
    .trim();
  return text.length > 300 ? `${text.slice(0, 300)}...` : text;
}

/**
 * Sends a Telegram message safely using HTML parse mode without letting send
 * failures become unhandled rejections.
 */
async function safeSendMessage(bot, chatId, text, options = {}) {
  try {
    return await bot.sendMessage(chatId, text, {
      parse_mode: 'HTML',
      ...options,
    });
  } catch (err) {
    const safeMsg = sanitizeTelegramText(err?.message || 'Unknown send error', process.env.TELEGRAM_BOT_TOKEN);
    console.error(`[Telegram Send Error] chat=${chatId} error="${safeMsg}"`);
    return null;
  }
}

async function safeAnswerCallbackQuery(bot, callbackQueryId, options = {}) {
  if (!callbackQueryId || typeof bot?.answerCallbackQuery !== 'function') return false;
  try {
    await bot.answerCallbackQuery(callbackQueryId, options);
    return true;
  } catch (err) {
    const safeMsg = sanitizeTelegramText(err?.message || 'Unknown callback answer error', process.env.TELEGRAM_BOT_TOKEN);
    console.error(`[Telegram Callback Answer Error] error="${safeMsg}"`);
    return false;
  }
}

async function safeEditOrSend(bot, chatId, messageId, text, options = {}) {
  if (messageId && typeof bot?.editMessageText === 'function') {
    try {
      return await bot.editMessageText(text, {
        chat_id: chatId,
        message_id: messageId,
        parse_mode: 'HTML',
        ...options,
      });
    } catch (err) {
      const rawMsg = typeof err?.message === 'string' ? err.message : '';
      const bodyDesc = typeof err?.response?.body?.description === 'string' ? err.response.body.description : '';
      if (/message is not modified/i.test(rawMsg) || /message is not modified/i.test(bodyDesc)) {
        return null;
      }
      const safeMsg = sanitizeTelegramText(rawMsg || bodyDesc || 'Edit failed', process.env.TELEGRAM_BOT_TOKEN);
      console.warn(`[Telegram Edit Fallback] chat=${chatId} error="${safeMsg}"`);
    }
  }
  return await safeSendMessage(bot, chatId, text, options);
}

/**
 * Pure polling-guard evaluator so lifecycle rules can be verified without
 * ever starting a live Telegram polling connection.
 */
function shouldStartTelegramPolling(env = process.env) {
  const token = env?.TELEGRAM_BOT_TOKEN;
  if (!token || typeof token !== 'string' || token.trim() === '') {
    return {
      allowed: false,
      code: 'MISSING_TOKEN',
      message: '⚠️ [Telegram Bot] TELEGRAM_BOT_TOKEN is not configured in .env. Bot will not start.',
    };
  }

  // Prevent accidental dual-polling of the production bot token from local development.
  // Production (NODE_ENV=production) auto-starts unless ENABLE_TELEGRAM_BOT=false;
  // non-production environments require explicit ENABLE_TELEGRAM_BOT=true.
  const enableFlag = typeof env?.ENABLE_TELEGRAM_BOT === 'string'
    ? env.ENABLE_TELEGRAM_BOT.trim().toLowerCase()
    : '';
  if (enableFlag === 'false') {
    return {
      allowed: false,
      code: 'EXPLICITLY_DISABLED',
      message: 'ℹ️ [Telegram Bot] Polling explicitly disabled (ENABLE_TELEGRAM_BOT=false).',
    };
  }
  if (env?.NODE_ENV !== 'production' && enableFlag !== 'true') {
    return {
      allowed: false,
      code: 'NON_PROD_GUARD',
      message:
        'ℹ️ [Telegram Bot] Polling skipped outside production to prevent dual-polling conflicts ' +
        '(set ENABLE_TELEGRAM_BOT=true with a dedicated dev bot token to enable locally).',
    };
  }

  return { allowed: true, code: 'ALLOWED', message: null };
}

/**
 * Initializes and starts the Telegram Bot polling instance.
 */
function startTelegramBot() {
  const guard = shouldStartTelegramPolling(process.env);
  if (!guard.allowed) {
    if (guard.code === 'MISSING_TOKEN') {
      console.warn(guard.message);
    } else {
      console.log(guard.message);
    }
    return null;
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;

  // Prevent starting while a previous instance is still shutting down
  if (stopPromise) {
    console.log('ℹ️ [Telegram Bot] Shutdown in progress; skipping restart.');
    return null;
  }

  // Prevent multiple polling instances
  if (botInstance && isPollingActive) {
    console.log('ℹ️ [Telegram Bot] Polling instance is already running.');
    return botInstance;
  }

  try {
    botInstance = new TelegramBot(token, { polling: true });
    isPollingActive = true;
    console.log('🤖 [Telegram Bot] Long polling started successfully.');

    // Resolve live bot username asynchronously without blocking startup
    const currentBot = botInstance;
    currentBot
      .getMe()
      .then((me) => {
        if (botInstance === currentBot && isPollingActive && me && typeof me.username === 'string' && me.username.trim()) {
          activeBotUsername = me.username.trim();
        }
      })
      .catch((err) => {
        const safeMsg = sanitizeTelegramText(err?.message || 'Unable to fetch bot username', token);
        console.warn(`[Telegram Bot] getMe lookup skipped: "${safeMsg}"`);
      });

    // Graceful, sanitized diagnostic error logging (never log raw error, request, headers, or token)
    botInstance.on('polling_error', (error) => {
      const code = error?.code || 'UNKNOWN';
      const httpStatus = error?.response?.statusCode ?? null;
      const body =
        error?.response?.body && typeof error.response.body === 'object'
          ? error.response.body
          : null;
      const apiErrorCode = body?.error_code ?? httpStatus ?? 'unknown';
      const rawDescription =
        typeof body?.description === 'string' && body.description
          ? body.description
          : typeof error?.message === 'string' && error.message
            ? error.message
            : 'No description';
      const description = sanitizeTelegramText(rawDescription, token) || 'No description';
      const retryAfter = Number.isFinite(body?.parameters?.retry_after)
        ? body.parameters.retry_after
        : null;

      const details = [`code=${code}`, `status=${apiErrorCode}`, `description="${description}"`];
      if (retryAfter !== null) {
        details.push(`retry_after=${retryAfter}s`);
      }

      console.error(`[Telegram Polling Error] ${details.join(' ')}`);

      if (apiErrorCode === 409) {
        console.error(
          '[Telegram Polling Error] Conflict (409): another process is polling this bot token or a webhook is active.'
        );
      } else if (apiErrorCode === 401) {
        console.error(
          '[Telegram Polling Error] Unauthorized (401): TELEGRAM_BOT_TOKEN appears invalid, revoked, or malformed.'
        );
      }
    });

    botInstance.on('error', (error) => {
      const safeMsg = sanitizeTelegramText(error?.message || 'Unknown error', token);
      console.error(`[Telegram Bot Error] ${safeMsg}`);
    });

    // Register unified message dispatcher
    setupCommandHandlers(botInstance);

    return botInstance;
  } catch (error) {
    const safeMsg = sanitizeTelegramText(error?.message || 'Initialization error', token);
    console.error(`❌ [Telegram Bot] Failed to initialize: ${safeMsg}`);
    isPollingActive = false;
    botInstance = null;
    return null;
  }
}

function detachBotListeners(instance) {
  if (!instance || typeof instance.removeAllListeners !== 'function') return;
  instance.removeAllListeners('polling_error');
  instance.removeAllListeners('error');
  instance.removeAllListeners('message');
  instance.removeAllListeners('callback_query');
}

/**
 * Stop polling gracefully on application shutdown.
 * Idempotent under concurrent signals (SIGINT/SIGTERM/unhandledRejection).
 */
async function stopTelegramBot() {
  if (stopPromise) return await stopPromise;
  if (!botInstance && !isPollingActive) return;

  const instance = botInstance;
  stopPromise = (async () => {
    try {
      if (instance && isPollingActive) {
        console.log('🛑 [Telegram Bot] Stopping long polling...');
        await instance.stopPolling();
        console.log('✅ [Telegram Bot] Stopped successfully.');
      }
    } catch (err) {
      const safeMsg = sanitizeTelegramText(err?.message || 'Unknown stop error', process.env.TELEGRAM_BOT_TOKEN);
      console.error(`[Telegram Bot] Error while stopping polling: ${safeMsg}`);
    } finally {
      detachBotListeners(instance);
      isPollingActive = false;
      botInstance = null;
      activeBotUsername = DEFAULT_BOT_USERNAME;
      clearAllTransientState();
      stopPromise = null;
    }
  })();

  return await stopPromise;
}

// ─── Command Handlers ───────────────────────────────────────────────────────

async function handleStartCommand(bot, chatId) {
  try {
    const user = await findLinkedUser(chatId);
    if (user) {
      return await safeSendMessage(bot, chatId, buildStartLinkedMessage(user), {
        reply_markup: buildMainMenuKeyboard(),
      });
    }
    return await safeSendMessage(bot, chatId, buildStartUnlinkedMessage());
  } catch (err) {
    console.error('[Telegram /start Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeSendMessage(bot, chatId, '❌ An error occurred while processing /start. Please try again later.');
  }
}

async function handleMenuCommand(bot, chatId, args) {
  if (args && args.trim()) {
    return await safeSendMessage(
      bot,
      chatId,
      `🏠 <b>Usage:</b> <code>/menu</code>\nOpens the interactive ByteBudget menu.`
    );
  }
  try {
    const user = await findLinkedUser(chatId);
    if (!user) {
      return await safeSendMessage(bot, chatId, buildLinkRequiredMessage());
    }
    return await safeSendMessage(bot, chatId, buildMainMenuMessage(user), {
      reply_markup: buildMainMenuKeyboard(),
    });
  } catch (err) {
    console.error('[Telegram /menu Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeSendMessage(bot, chatId, '❌ Could not open menu. Please try again later.');
  }
}

async function handleHelpCommand(bot, chatId) {
  return await safeSendMessage(bot, chatId, buildHelpMessage(), {
    reply_markup: buildBackToMenuKeyboard(),
  });
}

async function handleLinkCommand(bot, chatId, rawCode) {
  if (!rawCode || !rawCode.trim()) {
    return await safeSendMessage(
      bot,
      chatId,
      `🔗 <b>Account Linking Instructions:</b>\n\n` +
      `1. Open ByteBudget in your browser.\n` +
      `2. Go to <b>Settings</b> ➔ <b>Telegram Bot</b>.\n` +
      `3. Click <b>Generate Linking Code</b>.\n` +
      `4. Send the code here as:\n` +
      `   <code>/link YOUR_CODE</code>\n\n` +
      `Example: <code>/link A3F9C1</code>`
    );
  }

  const rateState = getLinkAttemptState(chatId);
  if (rateState.isLimited) {
    return await safeSendMessage(
      bot,
      chatId,
      `⏳ <b>Too many invalid linking attempts.</b>\n\n` +
      `Please wait a few minutes before trying again, or generate a fresh code in ByteBudget Settings.`
    );
  }

  const code = rawCode.trim().toUpperCase();
  const now = new Date();

  try {
    // Find user with this active code
    const user = await User.findOne({
      'telegramLinkingCode.code': code,
    });

    if (!user) {
      recordFailedLinkAttempt(chatId);
      return await safeSendMessage(
        bot,
        chatId,
        '❌ <b>Invalid linking code.</b>\n\nPlease verify your code in ByteBudget Settings and try again.'
      );
    }

    // Check if code has expired
    if (!user.telegramLinkingCode.expiresAt || now > user.telegramLinkingCode.expiresAt) {
      // Clear expired code
      await User.updateOne(
        { _id: user._id, 'telegramLinkingCode.code': code },
        { $set: { 'telegramLinkingCode.code': null, 'telegramLinkingCode.expiresAt': null } }
      );
      recordFailedLinkAttempt(chatId);
      return await safeSendMessage(
        bot,
        chatId,
        '⏱️ <b>This linking code has expired.</b>\n\nLinking codes are valid for 5 minutes. Please generate a fresh code in ByteBudget Settings.'
      );
    }

    // Check if this Telegram ID is already linked to a DIFFERENT ByteBudget account
    const existingAccount = await User.findOne({
      telegramChatId: String(chatId),
      _id: { $ne: user._id },
    });

    if (existingAccount) {
      recordFailedLinkAttempt(chatId);
      return await safeSendMessage(
        bot,
        chatId,
        `⚠️ <b>This Telegram account is already linked to another ByteBudget account</b> (${escapeHtml(truncateText(existingAccount.email, 120))}).\n\n` +
        `Please unlink that account first using /unlink before linking a new account.`
      );
    }

    // Atomically consume the single-use code and link the Telegram account
    const linkedUser = await User.findOneAndUpdate(
      {
        _id: user._id,
        'telegramLinkingCode.code': code,
        'telegramLinkingCode.expiresAt': { $gt: now },
      },
      {
        $set: {
          telegramChatId: String(chatId),
          'telegramLinkingCode.code': null,
          'telegramLinkingCode.expiresAt': null,
        },
      },
      { new: true }
    );

    if (!linkedUser) {
      recordFailedLinkAttempt(chatId);
      return await safeSendMessage(
        bot,
        chatId,
        '❌ <b>This linking code is no longer valid or has already been used.</b>\n\nPlease generate a fresh code in ByteBudget Settings.'
      );
    }

    clearFailedLinkAttempts(chatId);

    return await safeSendMessage(
      bot,
      chatId,
      `✅ <b>Account Linked Successfully!</b>\n\n` +
      `Welcome, <b>${escapeHtml(linkedUser.name)}</b>! Your Telegram account is now connected to <b>${escapeHtml(linkedUser.email)}</b>.\n\n` +
      `You can now log transactions directly from chat:\n` +
      `• <i>Spent 150 on lunch</i>\n` +
      `• <i>Received 26000 salary</i>\n` +
      `• <i>Invested 1000 in SIP</i>\n\n` +
      `Check your balance anytime with /balance.`
    );
  } catch (err) {
    if (err && err.code === 11000) {
      return await safeSendMessage(
        bot,
        chatId,
        '⚠️ <b>This Telegram account is already linked to another ByteBudget account.</b>\n\n' +
        'Please unlink that account first using /unlink before linking a new account.'
      );
    }
    console.error('[Telegram /link Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeSendMessage(bot, chatId, '❌ An error occurred while linking your account. Please try again.');
  }
}

async function handleUnlinkCommand(bot, chatId) {
  try {
    const previousUser = await User.findOneAndUpdate(
      { telegramChatId: String(chatId) },
      {
        $unset: { telegramChatId: 1 },
        $set: {
          'telegramLinkingCode.code': null,
          'telegramLinkingCode.expiresAt': null,
        },
      },
      { new: false }
    );

    if (!previousUser) {
      return await safeSendMessage(
        bot,
        chatId,
        'ℹ️ This Telegram account is not currently linked to any ByteBudget account.'
      );
    }

    clearFailedLinkAttempts(chatId);

    return await safeSendMessage(
      bot,
      chatId,
      `✅ <b>Your Telegram account has been unlinked from ByteBudget</b> (${escapeHtml(previousUser.email)}).\n\n` +
      `You can reconnect anytime using /link with a new code from Settings.`
    );
  } catch (err) {
    console.error('[Telegram /unlink Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeSendMessage(bot, chatId, '❌ Failed to unlink account. Please try again.');
  }
}

async function handleBalanceCommand(bot, chatId, editMessageId = null, preloadedUser = null) {
  try {
    const user = preloadedUser || (await findLinkedUser(chatId));
    if (!user) {
      return await safeEditOrSend(bot, chatId, editMessageId, buildLinkRequiredMessage());
    }

    const summary = await getBalanceSummary(user._id);
    return await safeEditOrSend(bot, chatId, editMessageId, buildBalanceMessage(user, summary), {
      reply_markup: buildSummaryKeyboard('balance'),
    });
  } catch (err) {
    console.error('[Telegram /balance Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeEditOrSend(
      bot,
      chatId,
      editMessageId,
      '❌ Could not retrieve balance. Please try again later.',
      { reply_markup: buildBackToMenuKeyboard() }
    );
  }
}

async function handleRecentCommand(bot, chatId, editMessageId = null, preloadedUser = null) {
  try {
    const user = preloadedUser || (await findLinkedUser(chatId));
    if (!user) {
      return await safeEditOrSend(bot, chatId, editMessageId, buildLinkRequiredMessage());
    }

    const recentTxns = await getRecentTransactions(user._id, 5);
    return await safeEditOrSend(bot, chatId, editMessageId, buildRecentTransactionsMessage(user, recentTxns), {
      reply_markup: buildSummaryKeyboard('recent'),
    });
  } catch (err) {
    console.error('[Telegram /recent Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeEditOrSend(
      bot,
      chatId,
      editMessageId,
      '❌ Could not retrieve recent transactions. Please try again later.',
      { reply_markup: buildBackToMenuKeyboard() }
    );
  }
}

async function handlePeriodReportCommand(bot, chatId, commandName, rangeResolver, now, args = '', editMessageId = null, preloadedUser = null) {
  if ((commandName === 'today' || commandName === 'yesterday') && args && args.trim()) {
    return await safeSendMessage(
      bot,
      chatId,
      `📊 <b>Usage:</b> <code>/${commandName}</code>\nShows your summary for ${commandName}.`
    );
  }
  try {
    const user = preloadedUser || (await findLinkedUser(chatId));
    if (!user) {
      return await safeEditOrSend(bot, chatId, editMessageId, buildLinkRequiredMessage());
    }

    const range = rangeResolver(user, now);
    if (!range.ok) {
      return await safeEditOrSend(bot, chatId, editMessageId, `⚠️ ${range.error}`, {
        reply_markup: buildBackToReportsKeyboard(),
      });
    }

    const summary = await getPeriodSummary(user._id, range.startUtc, range.endUtc);
    return await safeEditOrSend(bot, chatId, editMessageId, buildPeriodReportMessage(user, range, summary), {
      reply_markup: buildReportResultKeyboard(),
    });
  } catch (err) {
    console.error(`[Telegram /${commandName} Error]`, sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeEditOrSend(
      bot,
      chatId,
      editMessageId,
      '❌ Could not generate report. Please try again later.',
      { reply_markup: buildBackToReportsKeyboard() }
    );
  }
}

async function handleDateCommand(bot, chatId, args, now) {
  const parts = args ? args.trim().split(/\s+/).filter(Boolean) : [];
  if (parts.length !== 1) {
    return await safeSendMessage(
      bot,
      chatId,
      `📅 <b>Usage:</b> <code>/date DD-MM-YYYY</code>\nExample: <code>/date 15-12-2026</code>`
    );
  }
  return await handlePeriodReportCommand(
    bot,
    chatId,
    'date',
    (user, refNow) => resolveSingleDateRange(parts[0], user, refNow),
    now
  );
}

async function handleReportCommand(bot, chatId, args, now) {
  const parts = args ? args.trim().split(/\s+/).filter(Boolean) : [];
  if (parts.length !== 2) {
    return await safeSendMessage(
      bot,
      chatId,
      `📊 <b>Usage:</b> <code>/report DD-MM-YYYY DD-MM-YYYY</code>\nExample: <code>/report 01-12-2026 30-12-2026</code>`
    );
  }
  return await handlePeriodReportCommand(
    bot,
    chatId,
    'report',
    (user, refNow) => resolveCustomDateRange(parts[0], parts[1], user, refNow),
    now
  );
}

async function handleMonthCommand(bot, chatId, args, now) {
  const parts = args ? args.trim().split(/\s+/).filter(Boolean) : [];
  if (parts.length > 1) {
    return await safeSendMessage(
      bot,
      chatId,
      `🗓️ <b>Usage:</b> <code>/month</code> or <code>/month MM-YYYY</code>\nExample: <code>/month 12-2026</code>`
    );
  }
  const rawMonth = parts.length === 1 ? parts[0] : '';
  return await handlePeriodReportCommand(
    bot,
    chatId,
    'month',
    (user, refNow) => resolveMonthRange(rawMonth, user, refNow),
    now
  );
}

async function handleBudgetCommand(bot, chatId, args, now, editMessageId = null, preloadedUser = null) {
  if (args && args.trim()) {
    return await safeSendMessage(
      bot,
      chatId,
      `🎯 <b>Usage:</b> <code>/budget</code>\nShows your current month budget and savings-goal progress.`
    );
  }
  try {
    const user = preloadedUser || (await findLinkedUser(chatId));
    if (!user) {
      return await safeEditOrSend(bot, chatId, editMessageId, buildLinkRequiredMessage());
    }

    const range = resolveMonthRange('', user, now);
    const budget = await getMonthlyBudgetSummary(user._id, user.preferences, range.startUtc, range.endUtc);
    return await safeEditOrSend(bot, chatId, editMessageId, buildBudgetMessage(user, range, budget), {
      reply_markup: buildSummaryKeyboard('budget'),
    });
  } catch (err) {
    console.error('[Telegram /budget Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeEditOrSend(
      bot,
      chatId,
      editMessageId,
      '❌ Could not retrieve budget summary. Please try again later.',
      { reply_markup: buildBackToMenuKeyboard() }
    );
  }
}

async function handleTopCommand(bot, chatId, args, now, editMessageId = null, preloadedUser = null) {
  if (args && args.trim()) {
    return await safeSendMessage(
      bot,
      chatId,
      `🏆 <b>Usage:</b> <code>/top</code>\nShows your top spending categories for the current month.`
    );
  }
  try {
    const user = preloadedUser || (await findLinkedUser(chatId));
    if (!user) {
      return await safeEditOrSend(bot, chatId, editMessageId, buildLinkRequiredMessage());
    }

    const range = resolveMonthRange('', user, now);
    const topData = await getTopCategories(user._id, range.startUtc, range.endUtc, 5);
    return await safeEditOrSend(bot, chatId, editMessageId, buildTopCategoriesMessage(user, range, topData), {
      reply_markup: buildReportResultKeyboard(),
    });
  } catch (err) {
    console.error('[Telegram /top Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeEditOrSend(
      bot,
      chatId,
      editMessageId,
      '❌ Could not retrieve top categories. Please try again later.',
      { reply_markup: buildBackToReportsKeyboard() }
    );
  }
}

async function handleNaturalLanguageMessage(bot, chatId, text, now = new Date()) {
  try {
    // 1. Authenticate user by Telegram Chat ID
    const user = await findLinkedUser(chatId);
    if (!user) {
      return await safeSendMessage(bot, chatId, buildLinkRequiredMessage());
    }

    // 2. Parse natural language message (timezone-aware date extraction & ambiguity checks)
    const parseResult = parseTelegramMessage(text, { user, now });

    if (!parseResult.success) {
      const heading = parseResult.needsClarification
        ? '🤔 <b>Need a quick clarification.</b>'
        : '❓ <b>Could not understand that transaction.</b>';
      return await safeSendMessage(
        bot,
        chatId,
        `${heading}\n\n` +
        `${escapeHtml(parseResult.reason)}\n\n` +
        `<b>Examples:</b>\n` +
        `• <code>Spent 150 on lunch</code>\n` +
        `• <code>Paid 800 yesterday for electricity</code>\n` +
        `• <code>Received 26,000 salary</code>\n` +
        `• <code>Invested 1000 in SIP</code>\n\n` +
        `Type /help for supported formats.`
      );
    }

    // 3. Short-window semantic duplicate guard + in-flight race lock (no schema change)
    const nowMs = now.getTime();
    const fingerprint = buildTransactionFingerprint(user._id, parseResult);
    if (
      isSemanticDuplicateTransaction(user._id, parseResult, nowMs) ||
      inFlightTransactionFingerprints.has(fingerprint)
    ) {
      const pendingToken = createPendingDuplicate(chatId, user._id, parseResult, nowMs);
      return await safeSendMessage(
        bot,
        chatId,
        `⚠️ <b>Possible duplicate skipped.</b>\n\n` +
        `This looks identical to a transaction you just logged (<b>${escapeHtml(truncateText(parseResult.description, 180))}</b>).\n` +
        `If it's a separate entry, tap <b>Save Anyway</b> below or add a note to the description.`,
        { reply_markup: buildDuplicateConfirmKeyboard(pendingToken) }
      );
    }

    // 4. Create the transaction (uses extracted date or current timestamp)
    let transaction;
    inFlightTransactionFingerprints.add(fingerprint);
    try {
      transaction = await Transaction.create({
        user: user._id,
        type: parseResult.type,
        category: parseResult.category,
        subcategory: parseResult.subcategory || '',
        amount: parseResult.amount,
        description: parseResult.description,
        budgetCategory: parseResult.budgetCategory || '',
        date: parseResult.date instanceof Date ? parseResult.date : now,
      });
      // Record fingerprint only after DB write succeeds
      recordTransactionFingerprint(user._id, parseResult, nowMs);
    } finally {
      inFlightTransactionFingerprints.delete(fingerprint);
    }

    // 5. Send Confirmation Response
    return await safeSendMessage(bot, chatId, buildTransactionConfirmationMessage(user, transaction), {
      reply_markup: buildSummaryKeyboard('balance'),
    });
  } catch (err) {
    console.error('[Telegram Transaction Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeSendMessage(
      bot,
      chatId,
      '❌ <b>Failed to record transaction.</b>\nPlease try again in a moment.'
    );
  }
}

/**
 * Unified message handler for commands and natural language messages.
 */
async function handleIncomingMessage(bot, msg, options = {}) {
  if (!msg || !msg.chat || !msg.text || typeof msg.text !== 'string') return;

  const chatId = msg.chat.id;
  if (isDuplicateMessage(chatId, msg.message_id)) return;

  const trimmedText = msg.text.trim();
  const botUsername = options.botUsername || activeBotUsername;
  const parsedCommand = parseCommand(trimmedText);

  if (parsedCommand) {
    // Ignore commands explicitly addressed to a different bot
    if (!isCommandForBot(parsedCommand, botUsername)) {
      return;
    }

    // Enforce private-chat restriction for all commands
    if (!isPrivateChat(msg)) {
      return await safeSendMessage(bot, chatId, buildPrivateChatOnlyMessage());
    }

    const now = options.now instanceof Date ? options.now : new Date();
    switch (parsedCommand.command) {
      case 'start':
        return await handleStartCommand(bot, chatId);
      case 'menu':
        return await handleMenuCommand(bot, chatId, parsedCommand.args);
      case 'help':
        return await handleHelpCommand(bot, chatId);
      case 'link':
        return await handleLinkCommand(bot, chatId, parsedCommand.args);
      case 'unlink':
        return await handleUnlinkCommand(bot, chatId);
      case 'balance':
        return await handleBalanceCommand(bot, chatId);
      case 'recent':
        return await handleRecentCommand(bot, chatId);
      case 'today':
        return await handlePeriodReportCommand(bot, chatId, 'today', resolveTodayRange, now, parsedCommand.args);
      case 'yesterday':
        return await handlePeriodReportCommand(bot, chatId, 'yesterday', resolveYesterdayRange, now, parsedCommand.args);
      case 'date':
        return await handleDateCommand(bot, chatId, parsedCommand.args, now);
      case 'report':
        return await handleReportCommand(bot, chatId, parsedCommand.args, now);
      case 'month':
        return await handleMonthCommand(bot, chatId, parsedCommand.args, now);
      case 'budget':
        return await handleBudgetCommand(bot, chatId, parsedCommand.args, now);
      case 'top':
        return await handleTopCommand(bot, chatId, parsedCommand.args, now);
      default:
        return await safeSendMessage(bot, chatId, buildUnknownCommandMessage(parsedCommand.command));
    }
  }

  // Never let malformed slash-prefixed strings (e.g. "/foo-bar 50") fall through to NL logging
  if (trimmedText.startsWith('/')) {
    if (!isPrivateChat(msg)) return;
    return await safeSendMessage(bot, chatId, buildUnknownCommandMessage(trimmedText.split(/\s+/)[0]));
  }

  // Non-command natural language message: restrict to private chats only
  if (!isPrivateChat(msg)) {
    return;
  }

  const now = options.now instanceof Date ? options.now : new Date();
  return await handleNaturalLanguageMessage(bot, chatId, trimmedText, now);
}

async function handleDuplicateConfirmationCallback(bot, chatId, messageId, action, token, now) {
  const nowMs = now.getTime();
  const user = await findLinkedUser(chatId);
  if (!user) {
    return await safeEditOrSend(bot, chatId, messageId, buildLinkRequiredMessage());
  }

  const entry = pendingDuplicateTransactions.get(token);
  if (
    !entry ||
    nowMs - entry.createdAt > PENDING_DUP_TTL_MS ||
    entry.chatId !== String(chatId) ||
    entry.userId !== String(user._id)
  ) {
    if (entry && nowMs - entry.createdAt > PENDING_DUP_TTL_MS) {
      pendingDuplicateTransactions.delete(token);
    }
    return await safeEditOrSend(
      bot,
      chatId,
      messageId,
      '⏱️ <b>This confirmation has expired or was already handled.</b>',
      { reply_markup: buildBackToMenuKeyboard() }
    );
  }

  // Atomically consume single-use pending confirmation before any async work
  pendingDuplicateTransactions.delete(token);

  if (action === 'tx:dup_cancel') {
    return await safeEditOrSend(
      bot,
      chatId,
      messageId,
      '✖️ <b>Cancelled.</b> Duplicate transaction was not saved.',
      { reply_markup: buildBackToMenuKeyboard() }
    );
  }

  const parseResult = entry.parseResult;
  const fingerprint = buildTransactionFingerprint(user._id, parseResult);
  inFlightTransactionFingerprints.add(fingerprint);
  try {
    const transaction = await Transaction.create({
      user: user._id,
      type: parseResult.type,
      category: parseResult.category,
      subcategory: parseResult.subcategory || '',
      amount: parseResult.amount,
      description: parseResult.description,
      budgetCategory: parseResult.budgetCategory || '',
      date: parseResult.date instanceof Date ? parseResult.date : now,
    });
    recordTransactionFingerprint(user._id, parseResult, nowMs);
    return await safeEditOrSend(
      bot,
      chatId,
      messageId,
      buildTransactionConfirmationMessage(user, transaction),
      { reply_markup: buildSummaryKeyboard('balance') }
    );
  } catch (err) {
    console.error('[Telegram Dup Confirm Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeEditOrSend(
      bot,
      chatId,
      messageId,
      '❌ <b>Failed to record transaction.</b>\nPlease try again in a moment.',
      { reply_markup: buildBackToMenuKeyboard() }
    );
  } finally {
    inFlightTransactionFingerprints.delete(fingerprint);
  }
}

/**
 * Centralized inline-keyboard callback_query handler.
 * Always acknowledges callback queries, validates against allowlist, enforces
 * private-chat & sender isolation, re-fetches linked user, and edits in place.
 */
async function handleCallbackQuery(bot, callbackQuery, options = {}) {
  const callbackId = callbackQuery?.id;
  const now = options.now instanceof Date ? options.now : new Date();
  const nowMs = now.getTime();

  if (!callbackQuery || !callbackQuery.message || !callbackQuery.message.chat) {
    await safeAnswerCallbackQuery(bot, callbackId, { text: 'Invalid action.' });
    return;
  }

  // Deduplicate repeated callback query IDs
  if (isDuplicateCallback(callbackId, nowMs)) {
    await safeAnswerCallbackQuery(bot, callbackId);
    return;
  }

  const message = callbackQuery.message;
  const chatId = message.chat.id;
  const messageId = message.message_id;

  // Enforce private chat and matching sender ID
  if (!isPrivateChat(message)) {
    await safeAnswerCallbackQuery(bot, callbackId, {
      text: 'Please use ByteBudget in a private chat.',
      show_alert: true,
    });
    return;
  }
  if (
    callbackQuery.from?.id === undefined ||
    callbackQuery.from?.id === null ||
    String(callbackQuery.from.id) !== String(chatId)
  ) {
    await safeAnswerCallbackQuery(bot, callbackId, {
      text: 'Unauthorized action.',
      show_alert: true,
    });
    return;
  }

  const parsed = parseCallbackData(callbackQuery.data);
  if (!parsed) {
    await safeAnswerCallbackQuery(bot, callbackId, {
      text: 'This button is no longer valid.',
      show_alert: true,
    });
    return;
  }

  // Stop the Telegram spinner immediately before DB/edit work
  await safeAnswerCallbackQuery(bot, callbackId);

  try {
    if (parsed.action === 'tx:dup_confirm' || parsed.action === 'tx:dup_cancel') {
      return await handleDuplicateConfirmationCallback(bot, chatId, messageId, parsed.action, parsed.token, now);
    }

    // Help stays viewable without leaking any account state
    if (parsed.action === 'nav:help') {
      return await safeEditOrSend(bot, chatId, messageId, buildHelpMessage(), {
        reply_markup: buildBackToMenuKeyboard(),
      });
    }

    // Re-authenticate linked user on every interactive menu/report/budget action
    const user = await findLinkedUser(chatId);
    if (!user) {
      return await safeEditOrSend(bot, chatId, messageId, buildLinkRequiredMessage());
    }

    switch (parsed.action) {
      case 'nav:menu':
        return await safeEditOrSend(bot, chatId, messageId, buildMainMenuMessage(user), {
          reply_markup: buildMainMenuKeyboard(),
        });
      case 'nav:balance':
        return await handleBalanceCommand(bot, chatId, messageId, user);
      case 'nav:recent':
        return await handleRecentCommand(bot, chatId, messageId, user);
      case 'nav:reports':
        return await safeEditOrSend(bot, chatId, messageId, buildReportsMenuMessage(), {
          reply_markup: buildReportsMenuKeyboard(),
        });
      case 'nav:budget':
        return await handleBudgetCommand(bot, chatId, '', now, messageId, user);
      case 'rpt:today':
        return await handlePeriodReportCommand(bot, chatId, 'today', resolveTodayRange, now, '', messageId, user);
      case 'rpt:yesterday':
        return await handlePeriodReportCommand(bot, chatId, 'yesterday', resolveYesterdayRange, now, '', messageId, user);
      case 'rpt:month':
        return await handlePeriodReportCommand(bot, chatId, 'month', (u, n) => resolveMonthRange('', u, n), now, '', messageId, user);
      case 'rpt:prev_month':
        return await handlePeriodReportCommand(bot, chatId, 'prev_month', resolvePreviousMonthRange, now, '', messageId, user);
      case 'rpt:top':
        return await handleTopCommand(bot, chatId, '', now, messageId, user);
      case 'rpt:custom_date':
        return await safeEditOrSend(bot, chatId, messageId, buildCustomDatePromptMessage(), {
          reply_markup: buildBackToReportsKeyboard(),
        });
      case 'rpt:custom_range':
        return await safeEditOrSend(bot, chatId, messageId, buildCustomRangePromptMessage(), {
          reply_markup: buildBackToReportsKeyboard(),
        });
      default:
        return await safeEditOrSend(bot, chatId, messageId, buildMainMenuMessage(user), {
          reply_markup: buildMainMenuKeyboard(),
        });
    }
  } catch (err) {
    console.error('[Telegram Callback Error]', sanitizeTelegramText(err?.message, process.env.TELEGRAM_BOT_TOKEN));
    return await safeEditOrSend(
      bot,
      chatId,
      messageId,
      '❌ Something went wrong. Please try again.',
      { reply_markup: buildBackToMenuKeyboard() }
    );
  }
}

/**
 * Register unified message and callback_query listeners on the bot instance.
 */
function setupCommandHandlers(bot) {
  bot.on('message', (msg) => {
    Promise.resolve(handleIncomingMessage(bot, msg)).catch((err) => {
      const safeMsg = sanitizeTelegramText(err?.message || 'Unhandled message error', process.env.TELEGRAM_BOT_TOKEN);
      console.error(`[Telegram Message Handler Error] ${safeMsg}`);
    });
  });

  bot.on('callback_query', (callbackQuery) => {
    Promise.resolve(handleCallbackQuery(bot, callbackQuery)).catch((err) => {
      const safeMsg = sanitizeTelegramText(err?.message || 'Unhandled callback error', process.env.TELEGRAM_BOT_TOKEN);
      console.error(`[Telegram Callback Handler Error] ${safeMsg}`);
    });
  });
}

module.exports = {
  shouldStartTelegramPolling,
  startTelegramBot,
  stopTelegramBot,
  detachBotListeners,
  findLinkedUser,
  isDuplicateMessage,
  clearProcessedMessages,
  isDuplicateCallback,
  clearProcessedCallbacks,
  createPendingDuplicate,
  clearPendingDuplicates,
  buildTransactionFingerprint,
  isSemanticDuplicateTransaction,
  recordTransactionFingerprint,
  clearRecentTransactionFingerprints,
  clearAllTransientState,
  getTransientStateSizes,
  DEDUP_TTL_MS,
  DEDUP_MAX_ENTRIES,
  CALLBACK_DEDUP_TTL_MS,
  CALLBACK_DEDUP_MAX_ENTRIES,
  DUPLICATE_TX_WINDOW_MS,
  DUPLICATE_TX_MAX_ENTRIES,
  PENDING_DUP_TTL_MS,
  PENDING_DUP_MAX_ENTRIES,
  LINK_RATE_MAX_ENTRIES,
  sanitizeTelegramText,
  handleIncomingMessage,
  handleCallbackQuery,
  getLinkAttemptState,
  recordFailedLinkAttempt,
  clearFailedLinkAttempts,
  DEFAULT_BOT_USERNAME,
};
