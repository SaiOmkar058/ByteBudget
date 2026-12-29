import { useState, useEffect, useCallback } from 'react';
import {
  FiPlus,
  FiX,
  FiEdit2,
  FiTrash2,
  FiZap,
  FiTrendingDown,
  FiCalendar,
  FiCheckCircle,
  FiSkipForward,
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
  validateDebtForm,
  computeDebtSummary,
  computeDebtProgress,
} from '../utils/recurring';
import '../styles/DebtTracker.css';

const DEBT_TYPES = [
  'Home Loan',
  'Car Loan',
  'Personal Loan',
  'Student Loan',
  'Education Loan',
  'Credit Card EMI',
  'Consumer EMI',
  'Other',
];

const buildDefaultForm = () => ({
  name: '',
  type: 'Personal Loan',
  principalAmount: '',
  interestRate: '',
  totalEMIs: '',
  emisPaid: '',
  emiAmount: '',
  automateEMI: false,
  startDate: getLocalDateInputValue(),
});

const scrollTopSafe = () => {
  const reduced =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
};

const DebtTracker = () => {
  const { user } = useAuth();
  const currency = user?.preferences?.currency || localStorage.getItem('currency') || 'INR';
  const symbol = getCurrencySymbol(currency);

  const [debts, setDebts] = useState([]);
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
  const [togglingId, setTogglingId] = useState(null);
  const [simulating, setSimulating] = useState(false);
  const [simResult, setSimResult] = useState(null);

  const fetchDebts = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const res = await api.get('/debts');
      setDebts(Array.isArray(res.data) ? res.data : []);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to load debts.';
      setFetchError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDebts();
  }, [fetchDebts]);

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

    const validation = validateDebtForm(formData);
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
        const res = await api.put(`/debts/${editingId}`, validation.payload);
        setDebts((prev) => prev.map((d) => (d._id === editingId ? res.data : d)));
        toast.success('Debt updated!');
      } else {
        const res = await api.post('/debts', validation.payload);
        setDebts((prev) => [res.data, ...prev]);
        toast.success('Debt added!');
      }
      resetForm();
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to save debt.';
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleEdit = (debt) => {
    setFormData({
      name: debt.name || '',
      type: debt.type || 'Personal Loan',
      principalAmount: debt.principalAmount ?? '',
      // Preserve explicit 0% interest as numeric 0 / '0'
      interestRate:
        debt.interestRate === null || debt.interestRate === undefined
          ? ''
          : debt.interestRate,
      totalEMIs: debt.totalEMIs ?? '',
      emisPaid: debt.emisPaid ?? 0,
      emiAmount: debt.emiAmount ?? '',
      automateEMI: Boolean(debt.automateEMI),
      startDate: debt.startDate ? toDateInputValue(debt.startDate) : '',
    });
    setEditingId(debt._id);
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
      await api.delete(`/debts/${id}`);
      setDebts((prev) => prev.filter((d) => d._id !== id));
      if (editingId === id) {
        resetForm();
      }
      setDeleteTarget(null);
      toast.success('Debt removed.');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete debt.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleToggleAutomate = async (debt) => {
    if (togglingId) return;
    const { isCompleted } = computeDebtProgress(debt);
    if (isCompleted) return;

    const nextAutomate = !debt.automateEMI;
    setTogglingId(debt._id);
    try {
      const res = await api.put(`/debts/${debt._id}`, { automateEMI: nextAutomate });
      setDebts((prev) => prev.map((d) => (d._id === debt._id ? res.data : d)));
      toast.success(
        `EMI auto-deduction ${nextAutomate ? 'enabled' : 'disabled'} for ${debt.name}.`
      );
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update auto-deduction setting.');
    } finally {
      setTogglingId(null);
    }
  };

  const handleSimulateEMI = async () => {
    if (simulating || automatedCount === 0) return;
    setSimulating(true);
    setSimResult(null);
    try {
      const res = await api.post('/transactions/automate-emi');
      const data = res.data || { processed: [], skipped: [] };
      setSimResult(data);
      await fetchDebts();
      if (data.processed?.length > 0) {
        toast.success(`${data.processed.length} EMI(s) deducted successfully!`);
      } else {
        toast.info('No eligible automated EMI debts found.');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'EMI simulation failed.');
    } finally {
      setSimulating(false);
    }
  };

  const { activePrincipal, totalMonthlyEMI, automatedCount } = computeDebtSummary(debts);

  return (
    <div className="debt-page">
      <PageHeader
        title="Loan & EMI Tracker"
        subtitle="Track active payoff progress and run monthly EMI deductions."
        actions={
          <div className="debt-header-actions">
            <button
              type="button"
              className={`debt-simulate-btn ${simulating ? 'btn-loading' : ''}`}
              onClick={handleSimulateEMI}
              disabled={simulating || automatedCount === 0}
              title={
                automatedCount === 0
                  ? 'Enable Auto EMI on at least one active loan first'
                  : 'Run monthly EMI deduction for active loans'
              }
            >
              <FiZap size={15} aria-hidden="true" />
              <span>
                {simulating ? 'Processing...' : `Trigger EMI (${automatedCount} active)`}
              </span>
            </button>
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
                  <span>Add Debt/Loan</span>
                </>
              )}
            </button>
          </div>
        }
      />

      {/* Summary Cards — Active (unpaid) loans only */}
      <section className="debt-summary-grid" aria-label="Active debt summary">
        <article className="debt-summary-card">
          <div className="debt-summary-icon is-expense" aria-hidden="true">
            <FiTrendingDown size={20} />
          </div>
          <div className="debt-summary-body">
            <p className="debt-summary-label">Active Debt Principal</p>
            <p className="debt-summary-value is-expense tabular-nums">
              {formatCurrency(activePrincipal, currency)}
            </p>
          </div>
        </article>

        <article className="debt-summary-card">
          <div className="debt-summary-icon is-warning" aria-hidden="true">
            <FiCalendar size={20} />
          </div>
          <div className="debt-summary-body">
            <p className="debt-summary-label">Monthly EMI Outflow</p>
            <p className="debt-summary-value is-warning tabular-nums">
              {formatCurrency(totalMonthlyEMI, currency)}
            </p>
          </div>
        </article>

        <article className="debt-summary-card">
          <div className="debt-summary-icon is-income" aria-hidden="true">
            <FiZap size={20} />
          </div>
          <div className="debt-summary-body">
            <p className="debt-summary-label">Auto-Deduction Active</p>
            <p className="debt-summary-value is-income tabular-nums">
              {automatedCount} {automatedCount === 1 ? 'Loan' : 'Loans'}
            </p>
          </div>
        </article>
      </section>

      {/* EMI Simulation Result */}
      {simResult && (
        <section
          className="debt-sim-card"
          role="status"
          aria-live="polite"
          aria-label="EMI simulation result"
        >
          <div className="debt-sim-head">
            <h3 className="debt-sim-title">
              <FiZap size={17} aria-hidden="true" />
              <span>EMI Simulation Result</span>
            </h3>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setSimResult(null)}
            >
              <FiX size={14} aria-hidden="true" />
              <span>Dismiss</span>
            </button>
          </div>

          {simResult.processed?.length > 0 && (
            <div className="debt-sim-group">
              <p className="debt-sim-label is-income">
                <FiCheckCircle size={14} aria-hidden="true" />
                <span>Processed ({simResult.processed.length})</span>
              </p>
              {simResult.processed.map((r) => (
                <div
                  key={r.transactionId || `${r.debtName}-${r.emisPaidNow}`}
                  className="debt-sim-row"
                >
                  <span className="debt-sim-name">{r.debtName}</span>
                  <span className="debt-sim-detail tabular-nums">
                    {formatCurrency(Number(r.emiAmount), currency)} · EMI {r.emisPaidNow}/
                    {r.emisPaidNow + r.remainingEMIs}
                  </span>
                </div>
              ))}
            </div>
          )}

          {simResult.skipped?.length > 0 && (
            <div className="debt-sim-group">
              <p className="debt-sim-label">
                <FiSkipForward size={14} aria-hidden="true" />
                <span>Skipped ({simResult.skipped.length})</span>
              </p>
              {simResult.skipped.map((s, idx) => (
                <div key={`${s.name}-${s.reason}-${idx}`} className="debt-sim-row">
                  <span className="debt-sim-name">{s.name}</span>
                  <span className="debt-sim-detail is-muted">{s.reason}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Add / Edit Form */}
      {showForm && (
        <section className="debt-card" aria-labelledby="debt-form-heading">
          <div className="debt-card-head">
            <span className="debt-head-icon" aria-hidden="true">
              {editingId ? <FiEdit2 size={17} /> : <FiPlus size={17} />}
            </span>
            <div>
              <h3 id="debt-form-heading" className="debt-form-title">
                {editingId ? 'Edit Debt / Loan' : 'Add Debt / Loan'}
              </h3>
              <p className="debt-form-subtitle">
                Enter 0% for No-Cost or Consumer EMIs.
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="debt-form" noValidate>
            <div className="debt-form-row debt-form-row-2">
              <div className="form-group debt-field">
                <label htmlFor="debt-name" className="form-label">
                  Loan Name *
                </label>
                <input
                  id="debt-name"
                  name="name"
                  type="text"
                  className={`form-input ${errorField === 'name' ? 'is-invalid' : ''}`}
                  value={formData.name}
                  onChange={handleChange}
                  placeholder="e.g. SBI Home Loan"
                  aria-invalid={errorField === 'name' || undefined}
                  aria-describedby={errorField === 'name' ? 'debt-form-error' : undefined}
                  required
                />
              </div>

              <div className="form-group debt-field">
                <label htmlFor="debt-type" className="form-label">
                  Type *
                </label>
                <CustomSelect
                  id="debt-type"
                  value={formData.type}
                  onChange={(val) => {
                    setFormData((prev) => ({ ...prev, type: val }));
                    clearFormError();
                  }}
                  options={DEBT_TYPES.map((t) => ({ value: t, label: t }))}
                  ariaLabel="Debt or loan type"
                  className="bb-select-full"
                />
              </div>
            </div>

            <div className="debt-form-row debt-form-row-3">
              <div className="form-group debt-field">
                <label htmlFor="debt-principal" className="form-label">
                  Principal Amount ({symbol}) *
                </label>
                <div className={`debt-currency-input ${errorField === 'principalAmount' ? 'is-invalid' : ''}`}>
                  <span className="debt-currency-prefix" aria-hidden="true">
                    {symbol}
                  </span>
                  <input
                    id="debt-principal"
                    type="number"
                    name="principalAmount"
                    className="debt-currency-field tabular-nums"
                    value={formData.principalAmount}
                    onChange={handleChange}
                    placeholder="e.g. 500000"
                    min="0.01"
                    step="0.01"
                    aria-invalid={errorField === 'principalAmount' || undefined}
                    aria-describedby={
                      errorField === 'principalAmount' ? 'debt-form-error' : undefined
                    }
                    required
                  />
                </div>
              </div>

              <div className="form-group debt-field">
                <label htmlFor="debt-interest-rate" className="form-label">
                  Interest Rate (% p.a.) *
                </label>
                <input
                  id="debt-interest-rate"
                  type="number"
                  name="interestRate"
                  className={`form-input tabular-nums ${errorField === 'interestRate' ? 'is-invalid' : ''}`}
                  value={formData.interestRate}
                  onChange={handleChange}
                  placeholder="0 for No-Cost EMI"
                  min="0"
                  step="0.01"
                  aria-invalid={errorField === 'interestRate' || undefined}
                  aria-describedby={
                    errorField === 'interestRate' ? 'debt-form-error' : undefined
                  }
                  required
                />
              </div>

              <div className="form-group debt-field">
                <label htmlFor="debt-emi-amount" className="form-label">
                  Monthly EMI ({symbol}) *
                </label>
                <div className={`debt-currency-input ${errorField === 'emiAmount' ? 'is-invalid' : ''}`}>
                  <span className="debt-currency-prefix" aria-hidden="true">
                    {symbol}
                  </span>
                  <input
                    id="debt-emi-amount"
                    type="number"
                    name="emiAmount"
                    className="debt-currency-field tabular-nums"
                    value={formData.emiAmount}
                    onChange={handleChange}
                    placeholder="e.g. 9500"
                    min="0.01"
                    step="0.01"
                    aria-invalid={errorField === 'emiAmount' || undefined}
                    aria-describedby={
                      errorField === 'emiAmount' ? 'debt-form-error' : undefined
                    }
                    required
                  />
                </div>
              </div>
            </div>

            <div className="debt-form-row debt-form-row-3">
              <div className="form-group debt-field">
                <label htmlFor="debt-total-emis" className="form-label">
                  Total EMIs *
                </label>
                <input
                  id="debt-total-emis"
                  type="number"
                  name="totalEMIs"
                  className={`form-input tabular-nums ${errorField === 'totalEMIs' ? 'is-invalid' : ''}`}
                  value={formData.totalEMIs}
                  onChange={handleChange}
                  placeholder="e.g. 60"
                  min="1"
                  step="1"
                  aria-invalid={errorField === 'totalEMIs' || undefined}
                  aria-describedby={errorField === 'totalEMIs' ? 'debt-form-error' : undefined}
                  required
                />
              </div>

              <div className="form-group debt-field">
                <label htmlFor="debt-emis-paid" className="form-label">
                  EMIs Already Paid
                </label>
                <input
                  id="debt-emis-paid"
                  type="number"
                  name="emisPaid"
                  className={`form-input tabular-nums ${errorField === 'emisPaid' ? 'is-invalid' : ''}`}
                  value={formData.emisPaid}
                  onChange={handleChange}
                  placeholder="0"
                  min="0"
                  step="1"
                  aria-invalid={errorField === 'emisPaid' || undefined}
                  aria-describedby={errorField === 'emisPaid' ? 'debt-form-error' : undefined}
                />
              </div>

              <div className="form-group debt-field">
                <label htmlFor="debt-start-date" className="form-label">
                  Loan Start Date
                </label>
                <DatePicker
                  id="debt-start-date"
                  name="startDate"
                  value={formData.startDate}
                  onChange={(val) => {
                    setFormData((prev) => ({ ...prev, startDate: val }));
                    clearFormError();
                  }}
                  currency={currency}
                  clearable
                  invalid={errorField === 'startDate'}
                  ariaLabel="Loan start date"
                />
              </div>
            </div>

            <label htmlFor="debt-automate-emi" className="debt-form-check">
              <input
                type="checkbox"
                id="debt-automate-emi"
                name="automateEMI"
                checked={formData.automateEMI}
                onChange={handleChange}
              />
              <span>Enable monthly EMI deduction (via Trigger EMI button)</span>
            </label>

            {formError && (
              <div id="debt-form-error" className="debt-error-banner" role="alert">
                <FiAlertCircle size={16} aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <div className="debt-form-btns">
              <button
                type="submit"
                className={`btn btn-primary ${submitting ? 'btn-loading' : ''}`}
                disabled={submitting}
              >
                {editingId ? <FiEdit2 size={15} aria-hidden="true" /> : <FiPlus size={15} aria-hidden="true" />}
                <span>{editingId ? 'Update Debt' : 'Add Debt'}</span>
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
        <div className="debt-card">
          <LoadingState message="Loading debts..." />
        </div>
      ) : fetchError ? (
        <div className="debt-fetch-error" role="alert">
          <div className="debt-fetch-error-body">
            <FiAlertCircle size={20} aria-hidden="true" />
            <div>
              <h3 className="debt-fetch-error-title">Unable to load debts</h3>
              <p className="debt-fetch-error-text">{fetchError}</p>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={fetchDebts}>
            <FiRefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      ) : debts.length === 0 ? (
        <EmptyState
          icon={<FiTrendingDown size={24} aria-hidden="true" />}
          title="No debts tracked"
          description="Add your loans and EMIs to monitor payoff progress and run monthly deductions."
          action={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setEditingId(null);
                setFormData(buildDefaultForm());
                setShowForm(true);
              }}
            >
              <FiPlus size={16} aria-hidden="true" />
              <span>Add First Debt</span>
            </button>
          }
        />
      ) : (
        <section className="debt-list" aria-label="Tracked loans and EMIs">
          {debts.map((debt) => {
            const {
              paid,
              total,
              remaining,
              progressPct,
              isCompleted,
              amountPaid,
              amountRemaining,
            } = computeDebtProgress(debt);
            const rateDisplay = Number(debt.interestRate) || 0;
            const isToggling = togglingId === debt._id;
            const isDeleting = deletingId === debt._id;

            return (
              <article
                key={debt._id}
                className={`debt-item-card ${isCompleted ? 'is-completed' : ''}`}
              >
                <div className="debt-item-top">
                  <div className="debt-item-info">
                    <span className="debt-type-badge">{debt.type}</span>
                    <h3 className="debt-item-name">{debt.name}</h3>
                    <p className="debt-item-meta tabular-nums">
                      Principal: {formatCurrency(Number(debt.principalAmount), currency)} @{' '}
                      {rateDisplay}% p.a.
                      {rateDisplay === 0 && (
                        <span className="debt-zero-rate-pill">No-Cost EMI</span>
                      )}
                    </p>
                  </div>

                  <div className="debt-item-controls">
                    <div className="debt-toggle-row">
                      <span className="debt-toggle-label">Auto EMI</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={Boolean(debt.automateEMI)}
                        aria-label={`Auto EMI for ${debt.name}`}
                        className={`debt-toggle-switch ${debt.automateEMI ? 'is-on' : 'is-off'}`}
                        onClick={() => handleToggleAutomate(debt)}
                        disabled={isCompleted || isToggling || Boolean(togglingId) || simulating}
                        title={
                          isCompleted
                            ? 'Loan completed'
                            : `${debt.automateEMI ? 'Disable' : 'Enable'} Auto EMI`
                        }
                      >
                        <span className="debt-toggle-knob" aria-hidden="true" />
                      </button>
                    </div>

                    <div className="debt-item-actions">
                      <button
                        type="button"
                        className="bb-icon-btn is-edit"
                        onClick={() => handleEdit(debt)}
                        title={`Edit ${debt.name}`}
                        aria-label={`Edit ${debt.name}`}
                        disabled={Boolean(deletingId) || simulating}
                      >
                        <FiEdit2 size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="bb-icon-btn is-delete"
                        onClick={() => setDeleteTarget(debt)}
                        title={`Delete ${debt.name}`}
                        aria-label={`Delete ${debt.name}`}
                        disabled={isDeleting || Boolean(deletingId) || simulating}
                      >
                        <FiTrash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>

                {/* Payoff Progress Bar */}
                <div className="debt-progress-wrap">
                  <div className="debt-progress-header">
                    <span className="debt-progress-label">Payoff Progress</span>
                    <span className="debt-progress-pct tabular-nums">
                      {Math.round(progressPct)}%
                    </span>
                  </div>
                  <div
                    className="debt-progress-track"
                    role="progressbar"
                    aria-label={`${debt.name} payoff progress`}
                    aria-valuenow={Math.round(progressPct)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className={`debt-progress-fill ${isCompleted ? 'is-completed' : ''}`}
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                  <div className="debt-progress-labels tabular-nums">
                    <span>
                      {paid}/{total} EMIs paid
                    </span>
                    {isCompleted ? (
                      <span className="debt-done-badge">
                        <FiCheckCircle size={13} aria-hidden="true" />
                        <span>Fully Paid</span>
                      </span>
                    ) : (
                      <span>{remaining} remaining</span>
                    )}
                  </div>
                </div>

                {/* Amount Breakdown */}
                <div className="debt-amounts">
                  <div className="debt-amount-item">
                    <span className="debt-amount-label">Monthly EMI</span>
                    <span className="debt-amount-val tabular-nums">
                      {formatCurrency(Number(debt.emiAmount), currency)}
                    </span>
                  </div>
                  <div className="debt-amount-item">
                    <span className="debt-amount-label">
                      EMI Paid Total{rateDisplay > 0 ? ' (incl. int.)' : ''}
                    </span>
                    <span className="debt-amount-val is-income tabular-nums">
                      {formatCurrency(amountPaid, currency)}
                    </span>
                  </div>
                  <div className="debt-amount-item">
                    <span className="debt-amount-label">
                      Remaining EMI Total{rateDisplay > 0 ? ' (incl. int.)' : ''}
                    </span>
                    <span className="debt-amount-val is-expense tabular-nums">
                      {formatCurrency(amountRemaining, currency)}
                    </span>
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Remove Debt"
        message={
          deleteTarget
            ? `Are you sure you want to remove "${deleteTarget.name}" (${formatCurrency(deleteTarget.principalAmount, currency)} principal)? This action cannot be undone.`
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

export default DebtTracker;
