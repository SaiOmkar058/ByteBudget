/**
 * Safe Telegram formatting, escaping, command parsing, and chat-type helpers.
 *
 * Uses Telegram HTML parse mode with strict escaping of all dynamic values so
 * characters like '_', '*', '`', '[', '<', '>', and '&' in user names, emails,
 * or descriptions never break message delivery or allow markup injection.
 */

const { formatCurrency, getCurrencyLocale, resolveCurrency } = require('./currency');
const { formatDisplayDate, resolveTimeZone } = require('./dateUtils');

/**
 * Escapes text for safe interpolation into Telegram HTML parse_mode messages.
 */
function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Returns true only for Telegram private (1:1 DM) chats.
 */
function isPrivateChat(msg) {
  return Boolean(msg && msg.chat && msg.chat.type === 'private');
}

/**
 * Parses a Telegram slash command with optional @BotName suffix and arguments.
 * Returns null if text is not a slash command.
 *
 * Examples:
 * - "/balance" -> { command: "balance", botUsername: null, args: "" }
 * - "/link@ByteBudget_ExpenseBot A3F9C1" -> { command: "link", botUsername: "ByteBudget_ExpenseBot", args: "A3F9C1" }
 * - "/recent@otherbot" -> { command: "recent", botUsername: "otherbot", args: "" }
 */
function parseCommand(text) {
  if (!text || typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed.startsWith('/')) return null;

  const match = trimmed.match(/^\/([A-Za-z0-9_]+)(?:@([A-Za-z0-9_]+))?(?:\s+([\s\S]*))?$/);
  if (!match) return null;

  return {
    command: match[1].toLowerCase(),
    botUsername: match[2] || null,
    args: (match[3] || '').trim(),
  };
}

/**
 * Checks whether a parsed command mentioning @BotName targets this bot.
 * If no @BotName was provided, returns true.
 */
function isCommandForBot(parsedCommand, expectedBotUsername) {
  if (!parsedCommand) return false;
  if (!parsedCommand.botUsername) return true;
  if (!expectedBotUsername) return true;
  return parsedCommand.botUsername.toLowerCase() === expectedBotUsername.toLowerCase();
}

function getUserCurrency(user) {
  return resolveCurrency(user?.preferences?.currency);
}

function formatUserAmount(amount, user) {
  return formatCurrency(amount, getUserCurrency(user));
}

function formatUserDate(dateValue, user, options = {}) {
  const currency = getUserCurrency(user);
  return formatDisplayDate(dateValue, {
    locale: getCurrencyLocale(currency),
    timeZone: resolveTimeZone(user),
    includeYear: options.includeYear !== false,
  });
}

function formatTransactionCategory(txn) {
  const category = txn?.category || 'Other';
  const subcategory = txn?.subcategory ? ` (${txn.subcategory})` : '';
  return `${category}${subcategory}`;
}

function buildLinkRequiredMessage() {
  return (
    `⚠️ <b>Your Telegram account is not linked to ByteBudget.</b>\n\n` +
    `To connect your account:\n` +
    `1. Open ByteBudget in your browser.\n` +
    `2. Go to <b>Settings</b> ➔ <b>Telegram Bot</b>.\n` +
    `3. Click <b>Generate Linking Code</b>.\n` +
    `4. Send <code>/link YOUR_CODE</code> in this chat.\n\n` +
    `⏱️ <i>Linking codes expire after 5 minutes.</i>`
  );
}

function buildPrivateChatOnlyMessage() {
  return (
    `🔒 <b>Private chat required.</b>\n\n` +
    `For your privacy and security, ByteBudget linking and financial commands only work in a direct message with this bot.`
  );
}

function buildStartLinkedMessage(user) {
  const name = escapeHtml(truncateText(user?.name || 'there', 80));
  const email = escapeHtml(truncateText(user?.email || '', 120));
  return (
    `👋 <b>Welcome back to ByteBudget, ${name}!</b> 📊\n\n` +
    `Your Telegram account is linked to <b>${email}</b>.\n\n` +
    `<b>Quick examples:</b>\n` +
    `• <i>Spent 150 on lunch</i>\n` +
    `• <i>Paid 800 for electricity</i>\n` +
    `• <i>Received 26000 salary</i>\n` +
    `• <i>Invested 1000 in SIP</i>\n\n` +
    `Use /balance for your summary, /recent for your latest activity, or /help for all commands.`
  );
}

function buildStartUnlinkedMessage() {
  return (
    `👋 <b>Welcome to ByteBudget Bot!</b> 📊\n\n` +
    `Track your expenses, income, and investments directly from Telegram.\n\n` +
    `<b>To link your ByteBudget account:</b>\n` +
    `1. Open ByteBudget in your browser.\n` +
    `2. Go to <b>Settings</b> ➔ <b>Telegram Bot</b>.\n` +
    `3. Click <b>Generate Linking Code</b>.\n` +
    `4. Send the code here as:\n` +
    `   <code>/link YOUR_CODE</code>\n\n` +
    `⏱️ <i>Linking codes expire in 5 minutes for your security.</i>`
  );
}

function formatPercent(value, decimals = 1) {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(decimals));
  return `${Object.is(rounded, -0) ? 0 : rounded}%`;
}

function formatSignedAmount(amount, currency) {
  const num = Number(amount);
  const safe = Number.isFinite(num) ? num : 0;
  const isPositiveNonZero = Number(safe.toFixed(2)) > 0;
  const sign = isPositiveNonZero ? '+' : '';
  return `${sign}${formatCurrency(safe, currency)}`;
}

function buildHelpMessage() {
  return (
    `📖 <b>ByteBudget Bot Help &amp; Commands</b>\n\n` +
    `<b>Account Commands:</b>\n` +
    `• /start — Welcome message &amp; account status\n` +
    `• /link <code>&lt;CODE&gt;</code> — Link your ByteBudget account\n` +
    `• /unlink — Disconnect your Telegram account\n` +
    `• /balance — All-time income, expenses, and net balance\n` +
    `• /recent — Your 5 most recent transactions\n` +
    `• /menu — Open the interactive menu\n\n` +
    `<b>Reports &amp; Insights:</b>\n` +
    `• /today — Today's summary (IST)\n` +
    `• /yesterday — Yesterday's summary (IST)\n` +
    `• /date <code>DD-MM-YYYY</code> — Summary for a specific date\n` +
    `• /report <code>DD-MM-YYYY DD-MM-YYYY</code> — Custom range report\n` +
    `• /month — Current month summary\n` +
    `• /month <code>MM-YYYY</code> — Summary for a specific month\n` +
    `• /budget — Current month budget &amp; savings progress\n` +
    `• /top — Top spending categories this month\n` +
    `• /help — Show this help message\n\n` +
    `<b>Adding Expenses:</b>\n` +
    `• <code>Spent 150 on lunch</code>\n` +
    `• <code>Paid 800 for electricity</code>\n` +
    `• <code>Spent 200 on petrol</code>\n` +
    `• <code>Bought 450 groceries</code>\n\n` +
    `<b>Adding Income:</b>\n` +
    `• <code>Received 26000 salary</code>\n` +
    `• <code>Received 500 from freelance work</code>\n` +
    `• <code>Got 200 cashback</code>\n\n` +
    `<b>Adding Investments:</b>\n` +
    `• <code>Invested 1000 in SIP</code>\n` +
    `• <code>Invested 2000 in RD</code>\n` +
    `• <code>Invested 5000 in stocks</code>\n\n` +
    `💡 <i>Investments are tracked separately under Savings/Investment.</i>\n` +
    `🔒 <i>All commands work only in private chats.</i>`
  );
}

function buildUnknownCommandMessage(commandName) {
  const raw = String(commandName || '');
  const label = raw.startsWith('/') ? raw : `/${raw}`;
  const safeCmd = escapeHtml(truncateText(label, 64));
  return (
    `❓ <b>Unknown command:</b> <code>${safeCmd}</code>\n\n` +
    `Use /help to see the list of supported commands and message examples.`
  );
}

function truncateText(value, maxLength = 180) {
  const str = value === null || value === undefined ? '' : String(value).trim();
  if (str.length <= maxLength) return str;
  return `${str.slice(0, maxLength - 1)}…`;
}

function buildBalanceMessage(user, summary) {
  const safeName = escapeHtml(truncateText(user?.name || 'ByteBudget User', 80));
  const currency = getUserCurrency(user);
  const balance = Number(summary?.balance) || 0;
  const isPositiveNonZero = Number(balance.toFixed(2)) > 0;
  const sign = isPositiveNonZero ? '+' : '';
  const totalIncome = formatCurrency(summary?.totalIncome || 0, currency);
  const totalExpenses = formatCurrency(summary?.totalExpenses || 0, currency);
  const netBalance = `${sign}${formatCurrency(balance, currency)}`;
  const count = Number(summary?.transactionCount) || 0;

  return (
    `💰 <b>ByteBudget Financial Summary</b>\n\n` +
    `👤 <b>Account:</b> ${safeName}\n` +
    `💱 <b>Currency:</b> ${escapeHtml(currency)}\n` +
    `🟢 <b>Total Income:</b> ${escapeHtml(totalIncome)}\n` +
    `🔴 <b>Total Expenses:</b> ${escapeHtml(totalExpenses)}\n` +
    `━━━━━━━━━━━━━━━━━━━━\n` +
    `💵 <b>Net Balance:</b> <b>${escapeHtml(netBalance)}</b>\n` +
    `📊 <b>Total Transactions:</b> ${count}\n\n` +
    `<i>All-time totals across your ByteBudget account.</i>`
  );
}

function buildRecentTransactionsMessage(user, recentTxns) {
  if (!recentTxns || recentTxns.length === 0) {
    return (
      `📭 <b>No transactions recorded yet.</b>\n\n` +
      `Try logging one now! For example:\n` +
      `<i>Spent 150 on lunch</i>\n` +
      `<i>Received 26000 salary</i>\n` +
      `<i>Invested 1000 in SIP</i>`
    );
  }

  const lines = [`📋 <b>Your ${recentTxns.length} Most Recent Transaction${recentTxns.length === 1 ? '' : 's'}:</b>\n`];
  recentTxns.forEach((txn, index) => {
    const isIncome = txn.type === 'income';
    const rawAmount = Number(txn.amount);
    const absAmount = Number.isFinite(rawAmount) ? Math.abs(rawAmount) : 0;
    const isZero = Number(absAmount.toFixed(2)) === 0;
    const icon = isIncome ? '🟢' : '🔴';
    const sign = isZero ? '' : isIncome ? '+' : '-';
    const amountText = escapeHtml(`${sign}${formatUserAmount(absAmount, user)}`);
    const dateStr = escapeHtml(formatUserDate(txn.date, user));
    const categoryLabel = formatTransactionCategory(txn);
    const desc = escapeHtml(truncateText(txn.description || categoryLabel, 180));
    const safeCategory = escapeHtml(truncateText(categoryLabel, 100));

    lines.push(
      `${index + 1}. ${icon} <b>${amountText}</b> • ${desc}\n` +
      `    └ <i>${safeCategory}</i> • ${dateStr}`
    );
  });

  lines.push(`\n<i>Dates shown in ${escapeHtml(resolveTimeZone(user))}.</i>`);
  return lines.join('\n');
}

function buildTransactionConfirmationMessage(user, transaction) {
  const typeDisplay = transaction.type === 'income' ? 'Income' : 'Expense';
  const amountText = escapeHtml(formatUserAmount(transaction.amount, user));
  const category = escapeHtml(truncateText(transaction.category || 'Other', 100));
  const subcategory = transaction.subcategory ? escapeHtml(truncateText(transaction.subcategory, 100)) : '';
  const description = escapeHtml(truncateText(transaction.description || transaction.category || 'Transaction', 200));
  const dateStr = escapeHtml(formatUserDate(transaction.date, user));

  let message =
    `✅ <b>Transaction added successfully!</b>\n\n` +
    `<b>Type:</b> ${typeDisplay}\n` +
    `<b>Amount:</b> ${amountText}\n` +
    `<b>Category:</b> ${category}\n` +
    (subcategory ? `<b>Subcategory:</b> ${subcategory}\n` : '') +
    `<b>Description:</b> ${description}\n` +
    `<b>Date:</b> ${dateStr}`;

  if (transaction.budgetCategory === 'Savings/Investment') {
    message += `\n<b>Budget Rule:</b> 💰 Savings/Investment`;
  }

  return message;
}

function buildPeriodReportMessage(user, range, summary) {
  const currency = getUserCurrency(user);
  const safeLabel = escapeHtml(range.label);
  const safeTz = escapeHtml(range.timeZone || resolveTimeZone(user));
  const count = Number(summary?.transactionCount) || 0;

  if (count === 0) {
    return (
      `📊 <b>Report: ${safeLabel}</b>\n\n` +
      `📭 No transactions recorded in this period.\n\n` +
      `<i>Timezone: ${safeTz}${range.dayCount > 1 ? ` • ${range.dayCount} days` : ''}</i>`
    );
  }

  const totalIncome = formatCurrency(summary.totalIncome || 0, currency);
  const consumption = formatCurrency(summary.consumptionExpenses || 0, currency);
  const investments = formatCurrency(summary.investments || 0, currency);
  const totalOutflows = formatCurrency(summary.totalOutflows || 0, currency);
  const netBalance = formatSignedAmount(summary.netBalance || 0, currency);

  const lines = [
    `📊 <b>Report: ${safeLabel}</b>`,
    ``,
    `🟢 <b>Income:</b> ${escapeHtml(totalIncome)}`,
    `🔴 <b>Consumption Expenses:</b> ${escapeHtml(consumption)}`,
    `📈 <b>Investments:</b> ${escapeHtml(investments)}`,
    `━━━━━━━━━━━━━━━━━━━━`,
    `💸 <b>Total Outflows:</b> ${escapeHtml(totalOutflows)}`,
    `💵 <b>Net Cash Flow:</b> <b>${escapeHtml(netBalance)}</b>`,
    `📌 <b>Savings &amp; Inv. Rate:</b> ${escapeHtml(formatPercent(summary.savingsRate))}`,
    `🧾 <b>Transactions:</b> ${count}`,
  ];

  // Add compact income composition when inflows mix earned and non-earned sources
  const breakdown = summary.incomeBreakdown || {};
  const hasMixedIncome =
    summary.totalIncome > 0 &&
    ((breakdown.investmentPassive || 0) > 0 || (breakdown.refunds || 0) > 0 || (breakdown.other || 0) > 0);
  if (hasMixedIncome) {
    const parts = [];
    if (breakdown.earned > 0) parts.push(`Earned ${formatCurrency(breakdown.earned, currency)}`);
    if (breakdown.investmentPassive > 0) parts.push(`Passive ${formatCurrency(breakdown.investmentPassive, currency)}`);
    if (breakdown.refunds > 0) parts.push(`Refunds ${formatCurrency(breakdown.refunds, currency)}`);
    if (breakdown.other > 0) parts.push(`Other ${formatCurrency(breakdown.other, currency)}`);
    lines.push(`\n<b>Income Mix:</b> ${escapeHtml(parts.join(' • '))}`);
  }

  // Highlight top consumption categories (never Investments)
  const topConsumption = (summary.categories?.consumption || []).slice(0, 3);
  if (topConsumption.length > 0) {
    lines.push(`\n<b>Top Consumption:</b>`);
    topConsumption.forEach((cat, idx) => {
      lines.push(
        `${idx + 1}. ${escapeHtml(truncateText(cat.category, 60))} — ` +
        `<b>${escapeHtml(formatCurrency(cat.amount, currency))}</b> (${escapeHtml(formatPercent(cat.percentage))})`
      );
    });
  }

  lines.push(`\n<i>${safeTz}${range.dayCount > 1 ? ` • ${range.dayCount} days` : ''} • ${escapeHtml(currency)}</i>`);
  return lines.join('\n');
}

function buildBudgetMessage(user, range, budget) {
  const currency = getUserCurrency(user);
  const safeLabel = escapeHtml(range.label);
  const safeTz = escapeHtml(range.timeZone || resolveTimeZone(user));

  const lines = [
    `🎯 <b>Monthly Budget: ${safeLabel}</b>`,
    ``,
    `🟢 <b>Income:</b> ${escapeHtml(formatCurrency(budget.totalIncome || 0, currency))}`,
    `🏠 <b>Needs:</b> ${escapeHtml(formatCurrency(budget.spending?.Need || 0, currency))}`,
    `🛍️ <b>Wants:</b> ${escapeHtml(formatCurrency(budget.spending?.Want || 0, currency))}`,
    `🔴 <b>Consumption Total:</b> ${escapeHtml(formatCurrency(budget.consumptionTotal || 0, currency))}`,
    `📈 <b>Savings / Investments:</b> ${escapeHtml(formatCurrency(budget.savingsAndInvestment || 0, currency))}`,
    `━━━━━━━━━━━━━━━━━━━━`,
  ];

  // Monthly budget target section (preserves null vs 0 vs positive)
  if (budget.monthlyBudget === null) {
    lines.push(`💼 <b>Monthly Budget:</b> Not set`);
  } else if (budget.monthlyBudget === 0) {
    lines.push(
      `💼 <b>Monthly Budget:</b> ${escapeHtml(formatCurrency(0, currency))}` +
      (budget.consumptionTotal > 0 ? ` ⚠️ <i>Exceeded by ${escapeHtml(formatCurrency(budget.consumptionTotal, currency))}</i>` : '')
    );
  } else {
    const pct = formatPercent(budget.budgetUsedPercent);
    const remaining = budget.budgetRemaining || 0;
    let statusLine;
    if (budget.budgetStatus === 'exceeded') {
      statusLine = `🚨 Over by ${escapeHtml(formatCurrency(Math.abs(remaining), currency))}`;
    } else if (budget.budgetStatus === 'warning') {
      statusLine = `⚠️ ${escapeHtml(formatCurrency(remaining, currency))} left`;
    } else {
      statusLine = `✅ ${escapeHtml(formatCurrency(remaining, currency))} left`;
    }
    lines.push(
      `💼 <b>Budget:</b> ${escapeHtml(formatCurrency(budget.consumptionTotal, currency))} / ${escapeHtml(formatCurrency(budget.monthlyBudget, currency))} (${escapeHtml(pct)})`,
      `    └ ${statusLine}`
    );
  }

  // Savings goal target section (accurate encouraging status)
  if (budget.savingsGoal === null) {
    lines.push(`🏦 <b>Savings Goal:</b> Not set`);
  } else if (budget.savingsGoal === 0) {
    lines.push(`🏦 <b>Savings Goal:</b> ${escapeHtml(formatCurrency(0, currency))}`);
  } else {
    const pct = formatPercent(budget.savingsGoalProgressPercent);
    let goalLine;
    if (budget.savingsStatus === 'achieved') {
      goalLine = `🎉 Goal achieved!`;
    } else if (budget.savingsStatus === 'close') {
      goalLine = `💪 ${escapeHtml(formatCurrency(budget.savingsGoalRemaining, currency))} to go`;
    } else {
      goalLine = `⏳ ${escapeHtml(formatCurrency(budget.savingsGoalRemaining, currency))} remaining`;
    }
    lines.push(
      `🏦 <b>Savings Goal:</b> ${escapeHtml(formatCurrency(budget.savingsAndInvestment, currency))} / ${escapeHtml(formatCurrency(budget.savingsGoal, currency))} (${escapeHtml(pct)})`,
      `    └ ${goalLine}`
    );
  }

  lines.push(`\n<i>${safeTz} • ${escapeHtml(currency)} • ${budget.transactionCount || 0} transaction(s)</i>`);
  return lines.join('\n');
}

function buildTopCategoriesMessage(user, range, topData) {
  const currency = getUserCurrency(user);
  const safeLabel = escapeHtml(range.label);
  const safeTz = escapeHtml(range.timeZone || resolveTimeZone(user));

  if (!topData || topData.transactionCount === 0) {
    return (
      `🏆 <b>Top Categories: ${safeLabel}</b>\n\n` +
      `📭 No transactions recorded this month.\n\n` +
      `<i>${safeTz} • ${escapeHtml(currency)}</i>`
    );
  }

  const lines = [`🏆 <b>Top Spending Categories: ${safeLabel}</b>\n`];

  if (!topData.topConsumption || topData.topConsumption.length === 0) {
    lines.push(`<i>No consumption expenses recorded this month.</i>`);
  } else {
    topData.topConsumption.forEach((cat, idx) => {
      lines.push(
        `${idx + 1}. <b>${escapeHtml(truncateText(cat.category, 60))}</b> — ` +
        `${escapeHtml(formatCurrency(cat.amount, currency))} (${escapeHtml(formatPercent(cat.percentage))})\n` +
        `    └ ${cat.count} transaction${cat.count === 1 ? '' : 's'}`
      );
    });
    lines.push(`\n🔴 <b>Total Consumption:</b> ${escapeHtml(formatCurrency(topData.consumptionExpenses || 0, currency))}`);
    if (topData.totalConsumptionCategories > topData.topConsumption.length) {
      lines.push(`<i>Showing top ${topData.topConsumption.length} of ${topData.totalConsumptionCategories} consumption categories.</i>`);
    }
  }

  if (topData.investments > 0) {
    lines.push(`\n📈 <b>Investments (excluded above):</b> ${escapeHtml(formatCurrency(topData.investments, currency))}`);
    (topData.topInvestments || []).forEach((inv) => {
      lines.push(
        `    • ${escapeHtml(truncateText(inv.category, 60))}: ${escapeHtml(formatCurrency(inv.amount, currency))} (${escapeHtml(formatPercent(inv.percentage))})`
      );
    });
  }

  lines.push(`\n<i>${safeTz} • ${escapeHtml(currency)}</i>`);
  return lines.join('\n');
}

// ─── Interactive Inline Keyboards & Callback Protocol ────────────────────────

const STATIC_CALLBACK_ACTIONS = new Set([
  'nav:menu',
  'nav:balance',
  'nav:recent',
  'nav:reports',
  'nav:budget',
  'nav:help',
  'rpt:today',
  'rpt:yesterday',
  'rpt:month',
  'rpt:prev_month',
  'rpt:top',
  'rpt:custom_date',
  'rpt:custom_range',
]);

const DUP_CALLBACK_REGEX = /^tx:dup_(confirm|cancel):([a-f0-9]{12})$/;

/**
 * Strictly validates callback_data against the static allowlist or server-issued
 * 12-hex duplicate-confirmation tokens. Never trusts user/entity IDs in callbacks.
 */
function parseCallbackData(rawData) {
  if (!rawData || typeof rawData !== 'string') return null;
  if (Buffer.byteLength(rawData, 'utf8') > 64) return null;
  if (STATIC_CALLBACK_ACTIONS.has(rawData)) {
    return { action: rawData, token: null };
  }
  const match = rawData.match(DUP_CALLBACK_REGEX);
  if (match) {
    return {
      action: match[1] === 'confirm' ? 'tx:dup_confirm' : 'tx:dup_cancel',
      token: match[2],
    };
  }
  return null;
}

function buildMainMenuMessage(user) {
  const safeName = escapeHtml(user?.name || 'there');
  return (
    `🏠 <b>ByteBudget Menu</b>\n\n` +
    `Hi <b>${safeName}</b>! Choose a section below, or type any expense, income, or investment message directly.`
  );
}

function buildReportsMenuMessage() {
  return (
    `📊 <b>Reports &amp; Insights</b>\n\n` +
    `Select a time period below to view your income, consumption expenses, and investments.`
  );
}

function buildCustomDatePromptMessage() {
  return (
    `📅 <b>Custom Date Report</b>\n\n` +
    `Send a date in <code>DD-MM-YYYY</code> format:\n` +
    `<code>/date 15-12-2026</code>\n\n` +
    `<i>Future dates are rejected automatically.</i>`
  );
}

function buildCustomRangePromptMessage() {
  return (
    `📆 <b>Custom Date Range Report</b>\n\n` +
    `Send a start and end date in <code>DD-MM-YYYY</code> format (inclusive, up to 366 days):\n` +
    `<code>/report 01-12-2026 30-12-2026</code>`
  );
}

function buildMainMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '💰 Balance', callback_data: 'nav:balance' },
        { text: '📋 Recent', callback_data: 'nav:recent' },
      ],
      [
        { text: '📊 Reports', callback_data: 'nav:reports' },
        { text: '🎯 Budget', callback_data: 'nav:budget' },
      ],
      [
        { text: '🏆 Top Categories', callback_data: 'rpt:top' },
        { text: '❓ Help', callback_data: 'nav:help' },
      ],
    ],
  };
}

function buildReportsMenuKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: 'Today', callback_data: 'rpt:today' },
        { text: 'Yesterday', callback_data: 'rpt:yesterday' },
      ],
      [
        { text: 'This Month', callback_data: 'rpt:month' },
        { text: 'Previous Month', callback_data: 'rpt:prev_month' },
      ],
      [{ text: '🏆 Top Categories', callback_data: 'rpt:top' }],
      [
        { text: '📅 Custom Date', callback_data: 'rpt:custom_date' },
        { text: '📆 Custom Range', callback_data: 'rpt:custom_range' },
      ],
      [{ text: '⬅️ Back to Menu', callback_data: 'nav:menu' }],
    ],
  };
}

function buildSummaryKeyboard(currentView = 'balance') {
  const secondButton =
    currentView === 'budget'
      ? { text: '💰 Balance', callback_data: 'nav:balance' }
      : { text: '🎯 Budget', callback_data: 'nav:budget' };
  return {
    inline_keyboard: [
      [
        { text: '📊 Reports', callback_data: 'nav:reports' },
        secondButton,
      ],
      [{ text: '⬅️ Back to Menu', callback_data: 'nav:menu' }],
    ],
  };
}

function buildReportResultKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '📊 Reports', callback_data: 'nav:reports' },
        { text: '🎯 Budget', callback_data: 'nav:budget' },
      ],
      [{ text: '⬅️ Back to Menu', callback_data: 'nav:menu' }],
    ],
  };
}

function buildBackToMenuKeyboard() {
  return {
    inline_keyboard: [[{ text: '⬅️ Back to Menu', callback_data: 'nav:menu' }]],
  };
}

function buildBackToReportsKeyboard() {
  return {
    inline_keyboard: [
      [
        { text: '📊 Back to Reports', callback_data: 'nav:reports' },
        { text: '⬅️ Menu', callback_data: 'nav:menu' },
      ],
    ],
  };
}

function buildDuplicateConfirmKeyboard(token) {
  return {
    inline_keyboard: [
      [
        { text: '✅ Save Anyway', callback_data: `tx:dup_confirm:${token}` },
        { text: '✖️ Cancel', callback_data: `tx:dup_cancel:${token}` },
      ],
    ],
  };
}

module.exports = {
  escapeHtml,
  truncateText,
  formatPercent,
  formatSignedAmount,
  isPrivateChat,
  parseCommand,
  isCommandForBot,
  parseCallbackData,
  getUserCurrency,
  formatUserAmount,
  formatUserDate,
  formatTransactionCategory,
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
};
