import { useState, useEffect, useCallback } from 'react';
import {
  FiPlus,
  FiX,
  FiEdit2,
  FiTrash2,
  FiCreditCard,
  FiCalendar,
  FiActivity,
  FiAlertCircle,
  FiRefreshCw,
} from 'react-icons/fi';
import { toast } from 'react-toastify';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import {
  PageHeader,
  CustomSelect,
  DatePicker,
  ConfirmModal,
  LoadingState,
  EmptyState,
} from '../components/Common';
import { formatCurrency, getCurrencySymbol } from '../utils/currency';
import { getLocalDateInputValue, toDateInputValue } from '../utils/date';
import {
  sortSubscriptionsByDueDate,
  computeSubscriptionTotals,
  getSubscriptionDueMeta,
  validateSubscriptionForm,
} from '../utils/recurring';
import '../styles/Subscriptions.css';

// Recognizable service brand emojis preserved; generic fallback uses FiCreditCard.
const SERVICE_EMOJIS = {
  Netflix: '🎬',
  Spotify: '🎵',
  YouTube: '▶️',
  Amazon: '📦',
  'Amazon Prime': '📦',
  Disney: '🏰',
  'Disney+': '🏰',
  Hotstar: '🌟',
  'Disney+ Hotstar': '🌟',
  Apple: '🍎',
  iCloud: '☁️',
  Notion: '📝',
  Figma: '🎨',
  GitHub: '🐙',
  ChatGPT: '🤖',
  OpenAI: '🤖',
  Duolingo: '🦉',
  Zoom: '📹',
  Slack: '💬',
  Dropbox: '📂',
  Adobe: '🖌️',
  VPN: '🔒',
  Gym: '💪',
};

const SERVICE_EMOJI_KEYS = Object.keys(SERVICE_EMOJIS).sort(
  (a, b) => b.length - a.length
);

const renderServiceIcon = (name = '') => {
  const lower = String(name).toLowerCase();
  const match = SERVICE_EMOJI_KEYS.find((key) =>
    lower.includes(key.toLowerCase())
  );
  if (match) {
    return (
      <span className="subs-service-emoji" aria-hidden="true">
        {SERVICE_EMOJIS[match]}
      </span>
    );
  }
  return <FiCreditCard size={18} aria-hidden="true" />;
};

const CATEGORIES = [
  'Entertainment',
  'Productivity',
  'Health & Fitness',
  'Storage',
  'Tools',
  'Education',
  'Other',
];

const buildDefaultForm = () => ({
  name: '',
  amount: '',
  billingCycle: 'monthly',
  category: 'Entertainment',
  nextDueDate: getLocalDateInputValue(),
  isActive: true,
});

const scrollTopSafe = () => {
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
};

const Subscriptions = () => {
  const { user } = useAuth();
  const currency = user?.preferences?.currency || localStorage.getItem('currency') || 'INR';
  const symbol = getCurrencySymbol(currency);

  const [subscriptions, setSubscriptions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [formData, setFormData] = useState(buildDefaultForm);
  const [formError, setFormError] = useState(null);
  const [errorField, setErrorField] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const fetchSubscriptions = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await api.get('/subscriptions');
      const rows = Array.isArray(res.data) ? res.data : [];
      setSubscriptions(sortSubscriptionsByDueDate(rows));
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to load subscriptions.';
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSubscriptions();
  }, [fetchSubscriptions]);

  const clearFormError = () => {
    if (formError) {
      setFormError(null);
      setErrorField(null);
    }
  };

  const handleChange = (e) => {
    const { name, type, checked, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
    clearFormError();
  };

  const resetForm = () => {
    setFormData(buildDefaultForm());
    setEditingId(null);
    setFormError(null);
    setErrorField(null);
    setShowForm(false);
  };

  const handleToggleForm = () => {
    if (showForm) {
      resetForm();
    } else {
      setEditingId(null);
      setFormData(buildDefaultForm());
      setFormError(null);
      setErrorField(null);
      setShowForm(true);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const validation = validateSubscriptionForm(formData);
    if (!validation.valid) {
      setFormError(validation.error);
      setErrorField(validation.field);
      toast.error(validation.error);
      return;
    }

    setSubmitting(true);
    setFormError(null);
    setErrorField(null);
    try {
      if (editingId) {
        const res = await api.put(`/subscriptions/${editingId}`, validation.payload);
        setSubscriptions((prev) =>
          sortSubscriptionsByDueDate(
            prev.map((s) => (s._id === editingId ? res.data : s))
          )
        );
        toast.success('Subscription updated!');
      } else {
        const res = await api.post('/subscriptions', validation.payload);
        setSubscriptions((prev) => sortSubscriptionsByDueDate([res.data, ...prev]));
        toast.success('Subscription added!');
      }
      resetForm();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save subscription.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (sub) => {
    setFormData({
      name: sub.name || '',
      amount: sub.amount ?? '',
      billingCycle: sub.billingCycle === 'yearly' ? 'yearly' : 'monthly',
      category: sub.category || 'Entertainment',
      nextDueDate: sub.nextDueDate ? toDateInputValue(sub.nextDueDate) : '',
      isActive: Boolean(sub.isActive),
    });
    setEditingId(sub._id);
    setFormError(null);
    setErrorField(null);
    setShowForm(true);
    scrollTopSafe();
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget || deletingId) return;
    const id = deleteTarget._id;
    setDeletingId(id);
    try {
      await api.delete(`/subscriptions/${id}`);
      setSubscriptions((prev) => prev.filter((s) => s._id !== id));
      if (editingId === id) {
        resetForm();
      }
      setDeleteTarget(null);
      toast.success('Subscription removed.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete subscription.');
    } finally {
      setDeletingId(null);
    }
  };

  const { activeCount, totalMonthly, totalYearly } = computeSubscriptionTotals(subscriptions);

  return (
    <div className="subs-page">
      <PageHeader
        title="Subscription Tracker"
        subtitle="Track your recurring SaaS, streaming, and service costs."
        actions={
          <button
            type="button"
            className={`btn ${showForm ? 'btn-secondary' : 'btn-primary'}`}
            onClick={handleToggleForm}
          >
            {showForm ? (
              <>
                <FiX size={16} aria-hidden="true" />
                <span>Cancel</span>
              </>
            ) : (
              <>
                <FiPlus size={16} aria-hidden="true" />
                <span>Add Subscription</span>
              </>
            )}
          </button>
        }
      />

      {/* Summary Cards */}
      <section className="subs-summary-grid" aria-label="Subscription cost summary">
        <article className="subs-summary-card">
          <div className="subs-summary-icon is-primary" aria-hidden="true">
            <FiCreditCard size={20} />
          </div>
          <div className="subs-summary-body">
            <p className="subs-summary-label">Monthly Cost</p>
            <p className="subs-summary-value tabular-nums">
              {formatCurrency(Math.round(totalMonthly), currency)}
            </p>
          </div>
        </article>

        <article className="subs-summary-card">
          <div className="subs-summary-icon is-info" aria-hidden="true">
            <FiCalendar size={20} />
          </div>
          <div className="subs-summary-body">
            <p className="subs-summary-label">Yearly Cost</p>
            <p className="subs-summary-value tabular-nums">
              {formatCurrency(Math.round(totalYearly), currency)}
            </p>
          </div>
        </article>

        <article className="subs-summary-card">
          <div className="subs-summary-icon is-income" aria-hidden="true">
            <FiActivity size={20} />
          </div>
          <div className="subs-summary-body">
            <p className="subs-summary-label">Active Services</p>
            <p className="subs-summary-value tabular-nums">{activeCount}</p>
          </div>
        </article>
      </section>

      {/* Add / Edit Form */}
      {showForm && (
        <section className="subs-card" aria-labelledby="subs-form-heading">
          <div className="subs-card-head">
            <span className="subs-head-icon" aria-hidden="true">
              {editingId ? <FiEdit2 size={17} /> : <FiPlus size={17} />}
            </span>
            <div>
              <h3 id="subs-form-heading" className="subs-form-title">
                {editingId ? 'Edit Subscription' : 'New Subscription'}
              </h3>
              <p className="subs-form-subtitle">
                {editingId
                  ? 'Update billing details and save your changes.'
                  : 'Add a recurring monthly or yearly subscription.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="subs-form" noValidate>
            <div className="subs-form-row">
              <div className="form-group subs-field">
                <label htmlFor="sub-name" className="form-label">
                  Service Name *
                </label>
                <input
                  id="sub-name"
                  name="name"
                  type="text"
                  className={`form-input ${errorField === 'name' ? 'is-invalid' : ''}`}
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g. Netflix, Spotify"
                  aria-invalid={errorField === 'name' || undefined}
                  aria-describedby={errorField === 'name' ? 'subs-form-error' : undefined}
                  required
                />
              </div>

              <div className="form-group subs-field">
                <label htmlFor="sub-amount" className="form-label">
                  Amount ({symbol}) *
                </label>
                <div className={`subs-currency-input ${errorField === 'amount' ? 'is-invalid' : ''}`}>
                  <span className="subs-currency-prefix" aria-hidden="true">
                    {symbol}
                  </span>
                  <input
                    id="sub-amount"
                    type="number"
                    name="amount"
                    className="subs-currency-field tabular-nums"
                    value={formData.amount}
                    onChange={handleChange}
                    placeholder="0.00"
                    min="0.01"
                    step="0.01"
                    aria-invalid={errorField === 'amount' || undefined}
                    aria-describedby={errorField === 'amount' ? 'subs-form-error' : undefined}
                    required
                  />
                </div>
              </div>
            </div>

            <div className="subs-form-row subs-form-row-3">
              <div className="form-group subs-field">
                <label htmlFor="sub-billing-cycle" className="form-label">
                  Billing Cycle
                </label>
                <CustomSelect
                  id="sub-billing-cycle"
                  value={formData.billingCycle}
                  onChange={(val) => {
                    setFormData((prev) => ({ ...prev, billingCycle: val }));
                    clearFormError();
                  }}
                  options={[
                    { value: 'monthly', label: 'Monthly' },
                    { value: 'yearly', label: 'Yearly' },
                  ]}
                  ariaLabel="Billing cycle"
                  className="bb-select-full"
                />
              </div>

              <div className="form-group subs-field">
                <label htmlFor="sub-category" className="form-label">
                  Category
                </label>
                <CustomSelect
                  id="sub-category"
                  value={formData.category}
                  onChange={(val) => {
                    setFormData((prev) => ({ ...prev, category: val }));
                    clearFormError();
                  }}
                  options={CATEGORIES.map((c) => ({ value: c, label: c }))}
                  ariaLabel="Subscription category"
                  className="bb-select-full"
                />
              </div>

              <div className="form-group subs-field">
                <label htmlFor="sub-next-due-date" className="form-label">
                  Next Due Date *
                </label>
                <DatePicker
                  id="sub-next-due-date"
                  name="nextDueDate"
                  value={formData.nextDueDate}
                  onChange={(val) => {
                    setFormData((prev) => ({ ...prev, nextDueDate: val }));
                    clearFormError();
                  }}
                  currency={currency}
                  invalid={errorField === 'nextDueDate'}
                  required
                  ariaLabel="Next due date"
                />
              </div>
            </div>

            <label htmlFor="sub-is-active" className="subs-form-check">
              <input
                type="checkbox"
                id="sub-is-active"
                name="isActive"
                checked={formData.isActive}
                onChange={handleChange}
              />
              <span>Active subscription (included in monthly/yearly totals)</span>
            </label>

            {formError && (
              <div id="subs-form-error" className="subs-error-banner" role="alert">
                <FiAlertCircle size={16} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="subs-form-btns">
              <button
                type="submit"
                className={`btn btn-primary ${submitting ? 'btn-loading' : ''}`}
                disabled={submitting}
              >
                {editingId ? <FiEdit2 size={15} aria-hidden="true" /> : <FiPlus size={15} aria-hidden="true" />}
                <span>{editingId ? 'Update Subscription' : 'Add Subscription'}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={resetForm}
                disabled={submitting}
              >
                Cancel
              </button>
            </div>
          </form>
        </section>
      )}

      {/* List / Loading / Error / Empty */}
      {loading ? (
        <div className="subs-card">
          <LoadingState message="Loading subscriptions..." />
        </div>
      ) : fetchError ? (
        <div className="subs-fetch-error" role="alert">
          <div className="subs-fetch-error-body">
            <FiAlertCircle size={20} aria-hidden="true" />
            <div>
              <h3 className="subs-fetch-error-title">Unable to load subscriptions</h3>
              <p className="subs-fetch-error-text">{fetchError}</p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={fetchSubscriptions}
          >
            <FiRefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      ) : subscriptions.length === 0 ? (
        <EmptyState
          icon={<FiCreditCard size={24} aria-hidden="true" />}
          title="No subscriptions yet"
          description="Add your streaming, SaaS, and service subscriptions to track recurring costs."
          action={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingId(null);
                setFormData(buildDefaultForm());
                setFormError(null);
                setErrorField(null);
                setShowForm(true);
              }}
            >
              <FiPlus size={16} aria-hidden="true" />
              <span>Add First Subscription</span>
            </button>
          }
        />
      ) : (
        <section className="subs-grid" aria-label="Subscriptions list">
          {subscriptions.map((sub) => {
            const amount = Number(sub.amount) || 0;
            const monthlyEquivalent = sub.billingCycle === 'yearly' ? amount / 12 : amount;
            const dueMeta = getSubscriptionDueMeta(sub.nextDueDate);
            const isDeleting = deletingId === sub._id;

            return (
              <article
                key={sub._id}
                className={`subs-item-card ${!sub.isActive ? 'is-inactive' : ''}`}
              >
                <div className="subs-item-header">
                  <div className="subs-item-icon">{renderServiceIcon(sub.name)}</div>
                  <div className="subs-item-title-wrap">
                    <h3 className="subs-item-name" title={sub.name}>
                      {sub.name}
                    </h3>
                    <span className="subs-category-badge">
                      {sub.category || 'Entertainment'}
                    </span>
                  </div>
                  <div className="subs-item-actions">
                    <button
                      type="button"
                      className="bb-icon-btn is-edit"
                      onClick={() => handleEdit(sub)}
                      title={`Edit ${sub.name}`}
                      aria-label={`Edit ${sub.name}`}
                      disabled={Boolean(deletingId)}
                    >
                      <FiEdit2 size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      className="bb-icon-btn is-delete"
                      onClick={() => setDeleteTarget(sub)}
                      title={`Delete ${sub.name}`}
                      aria-label={`Delete ${sub.name}`}
                      disabled={isDeleting || Boolean(deletingId)}
                    >
                      <FiTrash2 size={16} aria-hidden="true" />
                    </button>
                  </div>
                </div>

                <div className="subs-item-body">
                  <div className="subs-amount-row">
                    <span className="subs-amount tabular-nums">
                      {formatCurrency(amount, currency)}
                    </span>
                    <span className="subs-cycle-label">
                      {sub.billingCycle === 'yearly' ? '/ year' : '/ month'}
                    </span>
                  </div>
                  {sub.billingCycle === 'yearly' && (
                    <p className="subs-monthly-equiv tabular-nums">
                      ≈ {formatCurrency(Math.round(monthlyEquivalent), currency)} / month
                    </p>
                  )}
                </div>

                <div className="subs-item-footer">
                  <span className={`subs-due-badge is-${dueMeta.status}`}>
                    {dueMeta.label}
                  </span>
                  {!sub.isActive && <span className="subs-paused-badge">Paused</span>}
                </div>
              </article>
            );
          })}
        </section>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Remove Subscription"
        message={
          deleteTarget
            ? `Are you sure you want to remove "${deleteTarget.name}" (${formatCurrency(deleteTarget.amount, currency)} / ${deleteTarget.billingCycle === 'yearly' ? 'year' : 'month'})? This action cannot be undone.`
            : ''
        }
        confirmLabel="Remove"
        cancelLabel="Cancel"
        variant="danger"
        loading={Boolean(deletingId)}
        onConfirm={handleConfirmDelete}
        onCancel={() => {
          if (!deletingId) setDeleteTarget(null);
        }}
      />
    </div>
  );
};

export default Subscriptions;
