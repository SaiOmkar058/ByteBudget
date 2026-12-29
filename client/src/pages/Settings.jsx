import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  FiUser,
  FiShield,
  FiDollarSign,
  FiSend,
  FiEye,
  FiEyeOff,
  FiCheck,
  FiCopy,
  FiClock,
  FiExternalLink,
  FiRefreshCw,
  FiAlertCircle,
  FiLock,
  FiArrowRight,
  FiZap,
} from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth';
import api from '../services/api';
import { PageHeader, CustomSelect, ConfirmModal, LoadingState } from '../components/Common';
import { CURRENCY_CONFIG, formatCurrency, getCurrencySymbol } from '../utils/currency';
import '../styles/Settings.css';

const VALID_SETTINGS_TABS = ['profile', 'security', 'budget', 'telegram'];

const SETTINGS_TABS = [
  { id: 'profile', label: 'Profile', icon: FiUser },
  { id: 'security', label: 'Security', icon: FiShield },
  { id: 'budget', label: 'Budget & Currency', icon: FiDollarSign },
  { id: 'telegram', label: 'Telegram Bot', icon: FiSend },
];

const TELEGRAM_COMMANDS = [
  { command: '/balance', description: 'Check your current net balance and totals' },
  { command: '/recent', description: 'View your 5 most recent transactions' },
  { command: 'Spent 150 on lunch', description: 'Instantly log a dining expense' },
  { command: 'Paid 800 for electricity', description: 'Record a utility bill payment' },
  { command: 'Received 26000 salary', description: 'Log an income transaction' },
  { command: 'Invested 1000 in SIP', description: 'Record savings or investment' },
];

const toInputString = (val) => (val === null || val === undefined ? '' : String(val));

const parseOptionalNonNegative = (raw) => {
  const trimmed = String(raw ?? '').trim();
  if (trimmed === '') return { isSet: false, isValid: true, value: null };
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num < 0) return { isSet: true, isValid: false, value: null };
  return { isSet: true, isValid: true, value: num };
};

const Settings = () => {
  const { user, updateUser, updatePreferences } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();

  const tabParam = searchParams.get('tab');
  const activeTab = VALID_SETTINGS_TABS.includes(tabParam) ? tabParam : 'profile';
  const tabRefs = useRef([]);
  const setActiveTab = (tab) => {
    setSearchParams({ tab });
  };

  const handleTabKeyDown = (event, index) => {
    let nextIndex = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % SETTINGS_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = SETTINGS_TABS.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    setActiveTab(SETTINGS_TABS[nextIndex].id);
    tabRefs.current[nextIndex]?.focus();
  };

  // Profile Settings
  const [profileData, setProfileData] = useState({
    name: user?.name || '',
    email: user?.email || '',
  });
  const [savingProfile, setSavingProfile] = useState(false);

  // Security Settings
  const [passwordData, setPasswordData] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPasswords, setShowPasswords] = useState({
    current: false,
    next: false,
    confirm: false,
  });
  const [passwordErrors, setPasswordErrors] = useState({});
  const [savingPassword, setSavingPassword] = useState(false);

  // Budget & Currency Settings (preserves saved values; never injects hardcoded 35000/10000)
  const [budgetSettings, setBudgetSettings] = useState({
    monthlyBudget: toInputString(user?.preferences?.monthlyBudget ?? localStorage.getItem('monthlyBudget')),
    savingsGoal: toInputString(user?.preferences?.savingsGoal ?? localStorage.getItem('savingsGoal')),
    currency: user?.preferences?.currency || localStorage.getItem('currency') || 'INR',
  });
  const [savingBudget, setSavingBudget] = useState(false);

  // Telegram Bot Settings
  const [telegramStatus, setTelegramStatus] = useState({
    isLinked: false,
    telegramChatId: null,
    botUsername: 'ByteBudget_ExpenseBot',
  });
  const [telegramInitialLoading, setTelegramInitialLoading] = useState(true);
  const [telegramError, setTelegramError] = useState('');
  const [linkingCode, setLinkingCode] = useState(null);
  const [codeExpiresAt, setCodeExpiresAt] = useState(null);
  const [timeLeft, setTimeLeft] = useState(0);
  const [loadingTelegram, setLoadingTelegram] = useState(false);
  const [copied, setCopied] = useState(false);
  const [isUnlinkModalOpen, setIsUnlinkModalOpen] = useState(false);

  const currencyOptions = useMemo(
    () =>
      Object.entries(CURRENCY_CONFIG).map(([code, config]) => ({
        value: code,
        label: `${code} (${config.symbol}) — ${config.name}`,
      })),
    []
  );

  const fetchTelegramStatus = useCallback(async ({ showLoading = false } = {}) => {
    if (showLoading) setTelegramInitialLoading(true);
    setTelegramError('');
    try {
      const res = await api.get('/auth/telegram/status');
      setTelegramStatus({
        isLinked: Boolean(res.data?.isLinked),
        telegramChatId: res.data?.telegramChatId || null,
        botUsername: res.data?.botUsername || 'ByteBudget_ExpenseBot',
      });
    } catch (err) {
      setTelegramError(
        err.response?.data?.message || 'Unable to check Telegram connection status.'
      );
    } finally {
      setTelegramInitialLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTelegramStatus({ showLoading: true });
  }, [fetchTelegramStatus]);

  useEffect(() => {
    if (user) {
      setProfileData({
        name: user.name || '',
        email: user.email || '',
      });
      if (user.preferences) {
        setBudgetSettings({
          monthlyBudget: toInputString(user.preferences.monthlyBudget),
          savingsGoal: toInputString(user.preferences.savingsGoal),
          currency: user.preferences.currency || 'INR',
        });
      }
    }
  }, [user]);

  // Countdown timer for linking code
  useEffect(() => {
    if (!codeExpiresAt) return;
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.floor((codeExpiresAt - new Date()) / 1000));
      setTimeLeft(remaining);
      if (remaining <= 0) {
        setLinkingCode(null);
        setCodeExpiresAt(null);
        setCopied(false);
        clearInterval(interval);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [codeExpiresAt]);

  // Poll for link completion when a code is active
  useEffect(() => {
    if (!linkingCode || telegramStatus.isLinked) return;
    const pollInterval = setInterval(async () => {
      try {
        const res = await api.get('/auth/telegram/status');
        if (res.data?.isLinked) {
          setTelegramStatus({
            isLinked: true,
            telegramChatId: res.data.telegramChatId || null,
            botUsername: res.data.botUsername || 'ByteBudget_ExpenseBot',
          });
          setLinkingCode(null);
          setCodeExpiresAt(null);
          setTimeLeft(0);
          setCopied(false);
          toast.success('Telegram account linked successfully!');
        }
      } catch {
        // Keep polling silently while code is active
      }
    }, 3000);
    return () => clearInterval(pollInterval);
  }, [linkingCode, telegramStatus.isLinked]);

  const handleGenerateLinkCode = async () => {
    setLoadingTelegram(true);
    setTelegramError('');
    try {
      const res = await api.post('/auth/telegram/link-code');
      setLinkingCode(res.data.code);
      setCodeExpiresAt(new Date(res.data.expiresAt));
      setTimeLeft(res.data.expiresInSeconds || 300);
      if (res.data.botUsername) {
        setTelegramStatus((prev) => ({ ...prev, botUsername: res.data.botUsername }));
      }
      setCopied(false);
      toast.success('New linking code generated. Valid for 5 minutes.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to generate linking code');
    } finally {
      setLoadingTelegram(false);
    }
  };

  const handleCopyCode = async () => {
    if (!linkingCode) return;
    const command = `/link ${linkingCode}`;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard unavailable');
      }
      await navigator.clipboard.writeText(command);
      setCopied(true);
      toast.info(`Copied command ${command} to clipboard`);
      setTimeout(() => setCopied(false), 3000);
    } catch {
      toast.error(`Could not copy automatically. Send ${command} in Telegram.`);
    }
  };

  const handleCopyCommand = async (cmd) => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('Clipboard unavailable');
      await navigator.clipboard.writeText(cmd);
      toast.info(`Copied "${cmd}" to clipboard`);
    } catch {
      toast.error('Clipboard access is unavailable in this browser context.');
    }
  };

  const handleConfirmUnlinkTelegram = async () => {
    setLoadingTelegram(true);
    try {
      await api.post('/auth/telegram/unlink');
      setTelegramStatus((prev) => ({
        isLinked: false,
        telegramChatId: null,
        botUsername: prev.botUsername || 'ByteBudget_ExpenseBot',
      }));
      setLinkingCode(null);
      setCodeExpiresAt(null);
      setTimeLeft(0);
      setCopied(false);
      setIsUnlinkModalOpen(false);
      toast.success('Telegram account disconnected.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to disconnect Telegram');
    } finally {
      setLoadingTelegram(false);
    }
  };

  const formatTimer = (seconds) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const handleProfileChange = (e) => {
    setProfileData((prev) => ({
      ...prev,
      [e.target.name]: e.target.value,
    }));
  };

  const handlePasswordChange = (e) => {
    const { name, value } = e.target;
    setPasswordData((prev) => ({ ...prev, [name]: value }));
    if (passwordErrors[name]) {
      setPasswordErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  const handleBudgetChange = (e) => {
    const { name, value } = e.target;
    setBudgetSettings((prev) => ({ ...prev, [name]: value }));
  };

  const handleProfileSubmit = async (e) => {
    e.preventDefault();
    const trimmedName = profileData.name.trim();
    if (!trimmedName) {
      toast.error('Full name cannot be empty');
      return;
    }

    setSavingProfile(true);
    try {
      const response = await api.put('/auth/profile', { name: trimmedName });
      updateUser(response.data);
      toast.success('Profile updated successfully!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handlePasswordSubmit = async (e) => {
    e.preventDefault();
    const nextErrors = {};

    if (!passwordData.currentPassword) {
      nextErrors.currentPassword = 'Enter your current password';
    }
    if (passwordData.newPassword.length < 6) {
      nextErrors.newPassword = 'Password must be at least 6 characters';
    }
    if (passwordData.newPassword !== passwordData.confirmPassword) {
      nextErrors.confirmPassword = 'Passwords do not match';
    }

    if (Object.keys(nextErrors).length > 0) {
      setPasswordErrors(nextErrors);
      toast.error(Object.values(nextErrors)[0]);
      return;
    }

    setPasswordErrors({});
    setSavingPassword(true);
    try {
      await api.put('/auth/password', {
        currentPassword: passwordData.currentPassword,
        newPassword: passwordData.newPassword,
      });
      setPasswordData({
        currentPassword: '',
        newPassword: '',
        confirmPassword: '',
      });
      setShowPasswords({ current: false, next: false, confirm: false });
      toast.success('Password updated successfully!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update password');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleBudgetSubmit = async (e) => {
    e.preventDefault();

    const parsedBudgetField = parseOptionalNonNegative(budgetSettings.monthlyBudget);
    const parsedSavingsField = parseOptionalNonNegative(budgetSettings.savingsGoal);

    if (!parsedBudgetField.isValid) {
      toast.error('Monthly spending limit must be 0 or a positive number');
      return;
    }
    if (!parsedSavingsField.isValid) {
      toast.error('Monthly savings goal must be 0 or a positive number');
      return;
    }

    // Build partial payload: omit blank fields so existing backend preferences are never overwritten
    const payload = { currency: budgetSettings.currency };
    if (parsedBudgetField.isSet) {
      payload.monthlyBudget = parsedBudgetField.value;
    }
    if (parsedSavingsField.isSet) {
      payload.savingsGoal = parsedSavingsField.value;
    }

    setSavingBudget(true);
    try {
      if (updatePreferences) {
        await updatePreferences(payload);
      } else {
        localStorage.setItem('currency', payload.currency);
        if (parsedBudgetField.isSet) {
          localStorage.setItem('monthlyBudget', String(parsedBudgetField.value));
        }
        if (parsedSavingsField.isSet) {
          localStorage.setItem('savingsGoal', String(parsedSavingsField.value));
        }
      }
      toast.success('Preferences saved successfully!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save preferences');
    } finally {
      setSavingBudget(false);
    }
  };

  // Strict frontend preview calculation distinguishing blank / 0 / positive values
  const previewBudget = parseOptionalNonNegative(budgetSettings.monthlyBudget);
  const previewSavings = parseOptionalNonNegative(budgetSettings.savingsGoal);
  const selectedSymbol = getCurrencySymbol(budgetSettings.currency);

  const budgetDisplay =
    previewBudget.isSet && previewBudget.isValid
      ? formatCurrency(previewBudget.value, budgetSettings.currency)
      : '—';

  const savingsDisplay =
    previewSavings.isSet && previewSavings.isValid
      ? formatCurrency(previewSavings.value, budgetSettings.currency)
      : '—';

  const goalPercentageDisplay =
    previewBudget.isSet &&
    previewBudget.isValid &&
    previewBudget.value > 0 &&
    previewSavings.isSet &&
    previewSavings.isValid
      ? `${((previewSavings.value / previewBudget.value) * 100).toFixed(1)}%`
      : '—';

  const botUsername = telegramStatus.botUsername || 'ByteBudget_ExpenseBot';
  const botUrl = `https://t.me/${botUsername}`;
  const userInitial = user?.name ? user.name.trim().charAt(0).toUpperCase() : 'U';

  return (
    <div className="settings-page">
      <div className="settings-shell">
        <PageHeader
          title="Settings"
          subtitle="Manage your profile, security, currency, budget targets, and Telegram integration."
        />

        {/* Accessible Tab Navigation */}
        <div className="settings-tabs" role="tablist" aria-label="Settings sections">
          {SETTINGS_TABS.map((tab, index) => {
            const isActive = activeTab === tab.id;
            const TabIcon = tab.icon;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                type="button"
                role="tab"
                id={`settings-tab-${tab.id}`}
                tabIndex={isActive ? 0 : -1}
                aria-selected={isActive}
                aria-controls={`settings-panel-${tab.id}`}
                className={`settings-tab ${isActive ? 'is-active' : ''}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, index)}
              >
                <TabIcon size={17} className="settings-tab-icon" aria-hidden="true" />
                <span className="settings-tab-label">{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Profile Tab */}
        {activeTab === 'profile' && (
          <div
            role="tabpanel"
            id="settings-panel-profile"
            aria-labelledby="settings-tab-profile"
            className="settings-grid"
          >
            <section className="settings-card">
              <div className="settings-card-header">
                <h2 className="settings-card-title">Profile Information</h2>
                <p className="settings-card-subtitle">
                  Update the display name shown across your ByteBudget workspace.
                </p>
              </div>
              <form onSubmit={handleProfileSubmit} className="settings-form">
                <div className="form-group">
                  <label htmlFor="profile-name" className="form-label">
                    Full Name
                  </label>
                  <input
                    id="profile-name"
                    type="text"
                    name="name"
                    className="form-input"
                    value={profileData.name}
                    onChange={handleProfileChange}
                    autoComplete="name"
                    required
                  />
                </div>

                <div className="form-group">
                  <label htmlFor="profile-email" className="form-label">
                    Email Address
                  </label>
                  <input
                    id="profile-email"
                    type="email"
                    name="email"
                    className="form-input settings-input-disabled"
                    value={profileData.email}
                    readOnly
                    disabled
                  />
                  <p className="settings-form-hint">
                    Your account email cannot be changed.
                  </p>
                </div>

                <div className="settings-form-actions">
                  <button
                    id="save-profile"
                    name="save-profile"
                    type="submit"
                    className={`btn btn-primary ${savingProfile ? 'btn-loading' : ''}`}
                    disabled={savingProfile}
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            </section>

            <aside className="settings-card settings-card-muted">
              <div className="settings-account-summary">
                <div className="settings-avatar-lg" aria-hidden="true">
                  {userInitial}
                </div>
                <div className="settings-account-meta">
                  <h3 className="settings-account-name">{user?.name || 'User'}</h3>
                  <p className="settings-account-email">{user?.email || ''}</p>
                </div>
              </div>
              <div className="settings-quick-links">
                <button
                  type="button"
                  className="settings-quick-link"
                  onClick={() => setActiveTab('security')}
                >
                  <span className="settings-quick-link-left">
                    <FiShield size={16} aria-hidden="true" />
                    <span>Password &amp; Security</span>
                  </span>
                  <FiArrowRight size={15} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="settings-quick-link"
                  onClick={() => setActiveTab('telegram')}
                >
                  <span className="settings-quick-link-left">
                    <FiSend size={16} aria-hidden="true" />
                    <span>Telegram Bot Integration</span>
                  </span>
                  <FiArrowRight size={15} aria-hidden="true" />
                </button>
              </div>
            </aside>
          </div>
        )}

        {/* Security Tab */}
        {activeTab === 'security' && (
          <div
            role="tabpanel"
            id="settings-panel-security"
            aria-labelledby="settings-tab-security"
            className="settings-grid"
          >
            <section className="settings-card">
              <div className="settings-card-header">
                <h2 className="settings-card-title">Change Password</h2>
                <p className="settings-card-subtitle">
                  Confirm your current password before setting a new one.
                </p>
              </div>
              <form onSubmit={handlePasswordSubmit} className="settings-form" noValidate>
                <div className="form-group">
                  <label htmlFor="current-password" className="form-label">
                    Current Password
                  </label>
                  <div className="settings-password-wrap">
                    <input
                      id="current-password"
                      type={showPasswords.current ? 'text' : 'password'}
                      name="currentPassword"
                      className={`form-input ${passwordErrors.currentPassword ? 'is-invalid' : ''}`}
                      value={passwordData.currentPassword}
                      onChange={handlePasswordChange}
                      autoComplete="current-password"
                      placeholder="Enter current password"
                      required
                    />
                    <button
                      type="button"
                      className="settings-password-toggle"
                      onClick={() =>
                        setShowPasswords((prev) => ({ ...prev, current: !prev.current }))
                      }
                      aria-label={showPasswords.current ? 'Hide current password' : 'Show current password'}
                    >
                      {showPasswords.current ? <FiEyeOff size={17} /> : <FiEye size={17} />}
                    </button>
                  </div>
                  {passwordErrors.currentPassword && (
                    <p className="settings-field-error">{passwordErrors.currentPassword}</p>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="new-password" className="form-label">
                    New Password
                  </label>
                  <div className="settings-password-wrap">
                    <input
                      id="new-password"
                      type={showPasswords.next ? 'text' : 'password'}
                      name="newPassword"
                      className={`form-input ${passwordErrors.newPassword ? 'is-invalid' : ''}`}
                      value={passwordData.newPassword}
                      onChange={handlePasswordChange}
                      autoComplete="new-password"
                      minLength="6"
                      placeholder="Enter new password"
                      required
                    />
                    <button
                      type="button"
                      className="settings-password-toggle"
                      onClick={() =>
                        setShowPasswords((prev) => ({ ...prev, next: !prev.next }))
                      }
                      aria-label={showPasswords.next ? 'Hide new password' : 'Show new password'}
                    >
                      {showPasswords.next ? <FiEyeOff size={17} /> : <FiEye size={17} />}
                    </button>
                  </div>
                  {passwordErrors.newPassword ? (
                    <p className="settings-field-error">{passwordErrors.newPassword}</p>
                  ) : (
                    <p className="settings-form-hint">Must be at least 6 characters.</p>
                  )}
                </div>

                <div className="form-group">
                  <label htmlFor="confirm-password" className="form-label">
                    Confirm New Password
                  </label>
                  <div className="settings-password-wrap">
                    <input
                      id="confirm-password"
                      type={showPasswords.confirm ? 'text' : 'password'}
                      name="confirmPassword"
                      className={`form-input ${passwordErrors.confirmPassword ? 'is-invalid' : ''}`}
                      value={passwordData.confirmPassword}
                      onChange={handlePasswordChange}
                      autoComplete="new-password"
                      placeholder="Re-enter new password"
                      required
                    />
                    <button
                      type="button"
                      className="settings-password-toggle"
                      onClick={() =>
                        setShowPasswords((prev) => ({ ...prev, confirm: !prev.confirm }))
                      }
                      aria-label={showPasswords.confirm ? 'Hide confirmation password' : 'Show confirmation password'}
                    >
                      {showPasswords.confirm ? <FiEyeOff size={17} /> : <FiEye size={17} />}
                    </button>
                  </div>
                  {passwordErrors.confirmPassword && (
                    <p className="settings-field-error">{passwordErrors.confirmPassword}</p>
                  )}
                </div>

                <div className="settings-form-actions">
                  <button
                    id="save-password"
                    name="save-password"
                    type="submit"
                    className={`btn btn-primary ${savingPassword ? 'btn-loading' : ''}`}
                    disabled={savingPassword}
                  >
                    Update Password
                  </button>
                </div>
              </form>
            </section>

            <aside className="settings-card settings-info-card">
              <div className="settings-info-header">
                <span className="settings-info-icon" aria-hidden="true">
                  <FiLock size={18} />
                </span>
                <h3 className="settings-info-title">Security Best Practices</h3>
              </div>
              <ul className="settings-info-list">
                <li>Use a strong, unique password mixing letters, numbers, and symbols.</li>
                <li>Never share your login credentials or Telegram linking codes.</li>
                <li>Update your password periodically, especially on shared devices.</li>
              </ul>
            </aside>
          </div>
        )}

        {/* Budget & Currency Tab */}
        {activeTab === 'budget' && (
          <div
            role="tabpanel"
            id="settings-panel-budget"
            aria-labelledby="settings-tab-budget"
            className="settings-grid"
          >
            <section className="settings-card">
              <div className="settings-card-header">
                <h2 className="settings-card-title">Budget &amp; Currency</h2>
                <p className="settings-card-subtitle">
                  Choose your display currency and configure monthly spending or savings targets.
                </p>
              </div>
              <form onSubmit={handleBudgetSubmit} className="settings-form">
                <div className="form-group">
                  <label className="form-label">Display Currency</label>
                  <CustomSelect
                    value={budgetSettings.currency}
                    onChange={(nextCurrency) =>
                      setBudgetSettings((prev) => ({ ...prev, currency: nextCurrency }))
                    }
                    options={currencyOptions}
                    ariaLabel="Select display currency"
                    className="bb-select-full"
                  />
                  <p className="settings-form-hint">
                    Changes display formatting only across dashboards and reports. It does not
                    convert or alter stored transaction amounts.
                  </p>
                </div>

                <div className="form-group">
                  <label htmlFor="monthly-budget" className="form-label">
                    Monthly Spending Limit
                  </label>
                  <div className="settings-currency-input">
                    <span className="settings-currency-prefix" aria-hidden="true">
                      {selectedSymbol}
                    </span>
                    <input
                      id="monthly-budget"
                      type="number"
                      name="monthlyBudget"
                      className="settings-currency-field tabular-nums"
                      value={budgetSettings.monthlyBudget}
                      onChange={handleBudgetChange}
                      min="0"
                      step="any"
                      placeholder="Leave blank to keep unchanged"
                    />
                  </div>
                  <p className="settings-form-hint">
                    Enter 0 or a positive amount. Leaving blank keeps your currently saved limit.
                  </p>
                </div>

                <div className="form-group">
                  <label htmlFor="savings-goal" className="form-label">
                    Monthly Savings Goal
                  </label>
                  <div className="settings-currency-input">
                    <span className="settings-currency-prefix" aria-hidden="true">
                      {selectedSymbol}
                    </span>
                    <input
                      id="savings-goal"
                      type="number"
                      name="savingsGoal"
                      className="settings-currency-field tabular-nums"
                      value={budgetSettings.savingsGoal}
                      onChange={handleBudgetChange}
                      min="0"
                      step="any"
                      placeholder="Leave blank to keep unchanged"
                    />
                  </div>
                  <p className="settings-form-hint">
                    Target amount to set aside each month. Leaving blank keeps your saved goal.
                  </p>
                </div>

                <div className="settings-form-actions">
                  <button
                    id="save-budget"
                    name="save-budget"
                    type="submit"
                    className={`btn btn-primary ${savingBudget ? 'btn-loading' : ''}`}
                    disabled={savingBudget}
                  >
                    Save Preferences
                  </button>
                </div>
              </form>
            </section>

            <aside className="settings-card settings-preview-card">
              <div className="settings-card-header settings-preview-header">
                <h3 className="settings-info-title">Budget Preview</h3>
                <span className="settings-currency-badge">{budgetSettings.currency}</span>
              </div>
              <div className="settings-preview-stats">
                <div className="settings-preview-row">
                  <span className="settings-preview-label">Monthly Limit</span>
                  <span className="settings-preview-value tabular-nums">{budgetDisplay}</span>
                </div>
                <div className="settings-preview-row">
                  <span className="settings-preview-label">Savings Goal</span>
                  <span className="settings-preview-value tabular-nums">{savingsDisplay}</span>
                </div>
                <div className="settings-preview-row">
                  <span className="settings-preview-label">Goal % of Limit</span>
                  <span className="settings-preview-value tabular-nums">
                    {goalPercentageDisplay}
                  </span>
                </div>
              </div>
              <p className="settings-preview-note">
                Displays &ldquo;&mdash;&rdquo; when unset, and &ldquo;&mdash;&rdquo; for goal
                percentage if the monthly limit is blank or zero.
              </p>
            </aside>
          </div>
        )}

        {/* Telegram Bot Tab */}
        {activeTab === 'telegram' && (
          <div
            role="tabpanel"
            id="settings-panel-telegram"
            aria-labelledby="settings-tab-telegram"
            className="settings-telegram-stack"
          >
            {telegramInitialLoading ? (
              <div className="settings-card">
                <LoadingState message="Checking Telegram connection status..." />
              </div>
            ) : (
              <>
                {telegramError && (
                  <div className="settings-alert-error" role="alert">
                    <span className="settings-alert-left">
                      <FiAlertCircle size={18} aria-hidden="true" />
                      <span>{telegramError}</span>
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fetchTelegramStatus({ showLoading: true })}
                    >
                      <FiRefreshCw size={14} aria-hidden="true" />
                      Retry
                    </button>
                  </div>
                )}

                <section className="settings-card">
                  <div className="settings-telegram-header">
                    <div>
                      <h2 className="settings-card-title">Telegram Bot Integration</h2>
                      <p className="settings-card-subtitle">
                        Link your Telegram account to log expenses, check your balance, and view
                        recent activity right from chat.
                      </p>
                    </div>
                    <span
                      className={`settings-status-pill ${
                        telegramStatus.isLinked ? 'is-connected' : 'is-disconnected'
                      }`}
                    >
                      <span className="settings-status-dot" aria-hidden="true" />
                      {telegramStatus.isLinked ? 'Connected' : 'Not Linked'}
                    </span>
                  </div>

                  {telegramStatus.isLinked ? (
                    <div className="settings-telegram-connected">
                      <div className="settings-bot-identity">
                        <div className="settings-bot-avatar" aria-hidden="true">
                          <FiSend size={22} />
                        </div>
                        <div className="settings-bot-details">
                          <h3 className="settings-bot-title">ByteBudget Telegram Bot</h3>
                          <p className="settings-bot-id">
                            Linked Chat ID:{' '}
                            <code className="settings-chat-id tabular-nums">
                              {telegramStatus.telegramChatId || 'Connected'}
                            </code>
                          </p>
                          <a
                            href={botUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="settings-bot-link"
                          >
                            <span>Open @{botUsername}</span>
                            <FiExternalLink size={14} aria-hidden="true" />
                          </a>
                        </div>
                      </div>

                      <div className="settings-telegram-actions">
                        <button
                          type="button"
                          onClick={() => setIsUnlinkModalOpen(true)}
                          className={`btn btn-danger ${loadingTelegram ? 'btn-loading' : ''}`}
                          disabled={loadingTelegram}
                        >
                          Disconnect Telegram
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="settings-telegram-connect">
                      <ol className="settings-steps">
                        <li className="settings-step">
                          <span className="settings-step-num">1</span>
                          <div className="settings-step-body">
                            <strong>Open the Telegram Bot</strong>
                            <p>
                              Start a chat with{' '}
                              <a
                                href={botUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="settings-inline-link"
                              >
                                @{botUsername}
                              </a>{' '}
                              in Telegram and tap <em>Start</em>.
                            </p>
                          </div>
                        </li>
                        <li className="settings-step">
                          <span className="settings-step-num">2</span>
                          <div className="settings-step-body">
                            <strong>Generate a single-use code</strong>
                            <p>Codes expire after 5 minutes and link only one Telegram account.</p>
                          </div>
                        </li>
                        <li className="settings-step">
                          <span className="settings-step-num">3</span>
                          <div className="settings-step-body">
                            <strong>Send the link command</strong>
                            <p>
                              Message the bot with{' '}
                              <code className="settings-code-pill">/link YOUR_CODE</code>.
                            </p>
                          </div>
                        </li>
                      </ol>

                      {linkingCode ? (
                        <div className="settings-code-box">
                          <span className="settings-code-label">Single-Use Linking Code</span>
                          <div className="settings-code-row">
                            <span className="settings-code-value tabular-nums">{linkingCode}</span>
                            <button
                              type="button"
                              onClick={handleCopyCode}
                              className="btn btn-secondary settings-copy-btn"
                            >
                              {copied ? (
                                <>
                                  <FiCheck size={16} aria-hidden="true" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <FiCopy size={16} aria-hidden="true" />
                                  <span>Copy /link</span>
                                </>
                              )}
                            </button>
                          </div>
                          <div className="settings-code-meta" aria-live="polite">
                            <span
                              className={`settings-code-timer ${timeLeft <= 60 ? 'is-urgent' : ''}`}
                            >
                              <FiClock size={14} aria-hidden="true" />
                              Expires in <strong>{formatTimer(timeLeft)}</strong>
                            </span>
                            <span className="settings-code-polling">
                              Waiting for /link command&hellip;
                            </span>
                          </div>
                          <p className="settings-code-hint">
                            Send <code className="settings-code-pill">/link {linkingCode}</code> to{' '}
                            <a
                              href={botUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="settings-inline-link"
                            >
                              @{botUsername}
                            </a>
                          </p>
                          <div className="settings-regenerate-row">
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={handleGenerateLinkCode}
                              disabled={loadingTelegram}
                            >
                              <FiRefreshCw size={14} aria-hidden="true" />
                              <span>Generate New Code</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={handleGenerateLinkCode}
                          className={`btn btn-primary btn-lg btn-block ${
                            loadingTelegram ? 'btn-loading' : ''
                          }`}
                          disabled={loadingTelegram}
                        >
                          <FiZap size={17} aria-hidden="true" />
                          <span>Generate Linking Code</span>
                        </button>
                      )}
                    </div>
                  )}
                </section>

                <section className="settings-card">
                  <div className="settings-card-header">
                    <h3 className="settings-info-title">Available Bot Commands</h3>
                    <p className="settings-card-subtitle">
                      Tap any command card to copy an example message for Telegram.
                    </p>
                  </div>
                  <div className="settings-commands-grid">
                    {TELEGRAM_COMMANDS.map((item) => (
                      <div key={item.command} className="settings-command-card">
                        <div className="settings-command-top">
                          <code className="settings-code-pill">{item.command}</code>
                          <button
                            type="button"
                            className="settings-command-copy"
                            onClick={() => handleCopyCommand(item.command)}
                            aria-label={`Copy command ${item.command}`}
                            title="Copy command"
                          >
                            <FiCopy size={14} aria-hidden="true" />
                          </button>
                        </div>
                        <p className="settings-command-desc">{item.description}</p>
                      </div>
                    ))}
                  </div>
                </section>
              </>
            )}
          </div>
        )}
      </div>

      <ConfirmModal
        isOpen={isUnlinkModalOpen}
        title="Disconnect Telegram"
        message="Are you sure you want to disconnect your Telegram account from ByteBudget? You can re-link it at any time using a new code."
        confirmLabel="Disconnect"
        cancelLabel="Cancel"
        variant="danger"
        loading={loadingTelegram}
        onConfirm={handleConfirmUnlinkTelegram}
        onCancel={() => setIsUnlinkModalOpen(false)}
      />
    </div>
  );
};

export default Settings;
