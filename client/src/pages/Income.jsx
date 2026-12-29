import { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import { FiPlus, FiEdit3, FiInbox } from 'react-icons/fi';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { PageHeader, CustomSelect, ConfirmModal, DatePicker } from '../components/Common';
import TransactionList from '../components/Transactions/TransactionList';
import { formatCurrency, getCurrencySymbol } from '../utils/currency';
import { getLocalDateInputValue, toDateInputValue } from '../utils/date';
import {
  INCOME_CATEGORIES,
  getSubcategories,
  normalizeCategory,
} from '../utils/categories';
import '../styles/Transactions.css';

const buildInitialForm = () => ({
  amount: '',
  category: 'Salary',
  subcategory: '',
  description: '',
  date: getLocalDateInputValue(),
});

const sortByDateDesc = (list) =>
  [...list].sort((a, b) => {
    const aTime = new Date(a.date).getTime() || 0;
    const bTime = new Date(b.date).getTime() || 0;
    return bTime - aTime;
  });

const Income = () => {
  const { user } = useAuth();
  const currency = user?.preferences?.currency || localStorage.getItem('currency') || 'INR';
  const location = useLocation();

  const [formData, setFormData] = useState(buildInitialForm);
  const [incomes, setIncomes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const handleEdit = useCallback((income) => {
    const normalizedCat = normalizeCategory(income.category, 'income');
    setFormData({
      amount: income.amount ?? '',
      category: normalizedCat,
      subcategory: income.subcategory || '',
      description: income.description || '',
      date: toDateInputValue(income.date),
    });
    setEditingId(income._id || income.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    fetchIncomes();
  }, []);

  useEffect(() => {
    if (location.state?.editTransaction?.type === 'income') {
      handleEdit(location.state.editTransaction);
      window.history.replaceState({}, document.title);
    }
  }, [location.state, handleEdit]);

  const fetchIncomes = async () => {
    try {
      const res = await api.get('/transactions');
      const rows = Array.isArray(res.data) ? res.data : [];
      setIncomes(sortByDateDesc(rows.filter((txn) => txn.type === 'income')));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to fetch income entries');
    } finally {
      setLoading(false);
    }
  };

  const handleCategoryChange = (newCategory) => {
    const availableSubs = getSubcategories(newCategory, 'income');
    setFormData((prev) => ({
      ...prev,
      category: newCategory,
      subcategory: availableSubs.includes(prev.subcategory) ? prev.subcategory : '',
    }));
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const resetForm = () => {
    setEditingId(null);
    setFormData(buildInitialForm());
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;

    const amountNum = Number(formData.amount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      toast.error('Please enter a valid amount greater than 0');
      return;
    }
    if (!formData.date) {
      toast.error('Please select a valid date');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...formData,
        type: 'income',
        amount: amountNum,
      };

      if (editingId) {
        const res = await api.put(`/transactions/${editingId}`, payload);
        setIncomes((prev) =>
          sortByDateDesc(prev.map((inc) => ((inc._id || inc.id) === editingId ? res.data : inc)))
        );
        toast.success('Income updated successfully!');
      } else {
        const res = await api.post('/transactions', payload);
        setIncomes((prev) => sortByDateDesc([res.data, ...prev]));
        toast.success('Income added successfully!');
      }

      resetForm();
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to save income');
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget._id || deleteTarget.id;
    setDeletingId(id);
    try {
      await api.delete(`/transactions/${id}`);
      setIncomes((prev) => prev.filter((inc) => (inc._id || inc.id) !== id));
      if (editingId === id) {
        resetForm();
      }
      setDeleteTarget(null);
      toast.success('Income deleted successfully!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete income');
    } finally {
      setDeletingId(null);
    }
  };

  const currentSubcategories = getSubcategories(formData.category, 'income');
  const totalIncome = incomes.reduce((sum, inc) => sum + (Number(inc.amount) || 0), 0);
  const symbol = getCurrencySymbol(currency);

  return (
    <div className="tx-page">
      <PageHeader
        title="Income"
        subtitle="Record salaries, freelance earnings, returns, and other inflows."
        badge={
          <span className="tx-header-pill is-income tabular-nums">
            Total: {formatCurrency(totalIncome, currency)}
          </span>
        }
      />

      <div className="tx-entry-grid">
        {/* Left: Sticky Add/Edit Form */}
        <section className="tx-card tx-card-sticky">
          <div className="tx-card-header">
            <div>
              <h2 className="tx-card-title">
                {editingId ? 'Edit Income' : 'Add Income'}
              </h2>
              <p className="tx-card-subtitle">
                {editingId
                  ? 'Update details and save your changes.'
                  : 'Log a new incoming transaction.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="tx-form">
            <div className="form-group">
              <label htmlFor="income-amount" className="form-label">
                Amount ({symbol}) *
              </label>
              <div className="tx-currency-input">
                <span className="tx-currency-prefix" aria-hidden="true">
                  {symbol}
                </span>
                <input
                  id="income-amount"
                  type="number"
                  name="amount"
                  className="tx-currency-field tabular-nums"
                  value={formData.amount}
                  onChange={handleChange}
                  placeholder="0.00"
                  required
                  min="0.01"
                  step="0.01"
                />
              </div>
            </div>

            <div className="form-group">
              <label htmlFor="income-category" className="form-label">
                Category *
              </label>
              <CustomSelect
                id="income-category"
                value={formData.category}
                onChange={handleCategoryChange}
                options={INCOME_CATEGORIES.map((cat) => ({
                  value: cat.name,
                  label: cat.name,
                }))}
                className="bb-select-full"
              />
            </div>

            {currentSubcategories.length > 0 && (
              <div className="form-group">
                <label htmlFor="income-subcategory" className="form-label">
                  Subcategory <span className="tx-optional-label">(Optional)</span>
                </label>
                <CustomSelect
                  id="income-subcategory"
                  value={formData.subcategory}
                  onChange={(val) => setFormData((prev) => ({ ...prev, subcategory: val }))}
                  options={[
                    { value: '', label: 'None' },
                    ...currentSubcategories.map((sub) => ({ value: sub, label: sub })),
                  ]}
                  className="bb-select-full"
                />
              </div>
            )}

            <div className="form-group">
              <label htmlFor="income-description" className="form-label">
                Description <span className="tx-optional-label">(Optional)</span>
              </label>
              <input
                type="text"
                id="income-description"
                name="description"
                className="form-input"
                value={formData.description}
                onChange={handleChange}
                placeholder="Where did this come from?"
              />
            </div>

            <div className="form-group">
              <label htmlFor="income-date" className="form-label">
                Date *
              </label>
              <DatePicker
                id="income-date"
                name="date"
                value={formData.date}
                onChange={(val) => setFormData((prev) => ({ ...prev, date: val }))}
                currency={currency}
                required
                ariaLabel="Income date"
              />
            </div>

            <div className="tx-form-actions">
              <button
                id="submit-income"
                name="submit-income"
                type="submit"
                className={`btn btn-primary btn-full ${submitting ? 'btn-loading' : ''}`}
                disabled={submitting}
              >
                {editingId ? <FiEdit3 size={16} aria-hidden="true" /> : <FiPlus size={16} aria-hidden="true" />}
                <span>{editingId ? 'Update Income' : 'Add Income'}</span>
              </button>
              {editingId && (
                <button
                  type="button"
                  className="btn btn-secondary btn-full"
                  onClick={resetForm}
                  disabled={submitting}
                >
                  Cancel Edit
                </button>
              )}
            </div>
          </form>
        </section>

        {/* Right: Hybrid Income Ledger */}
        <section className="tx-card tx-entry-list-card">
          <div className="tx-card-header">
            <div>
              <h2 className="tx-card-title">Recent Income</h2>
              <p className="tx-card-subtitle">Sorted newest first by transaction date.</p>
            </div>
            <span className="tx-count-pill tabular-nums">
              {incomes.length} {incomes.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>

          <TransactionList
            transactions={incomes}
            currency={currency}
            loading={loading}
            loadingMessage="Loading income entries..."
            emptyIcon={<FiInbox size={24} aria-hidden="true" />}
            emptyTitle="No income recorded yet"
            emptyDescription="Use the form to add your first income entry."
            deletingId={deletingId}
            onEdit={handleEdit}
            onDelete={setDeleteTarget}
          />
        </section>
      </div>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Income"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.description?.trim() || deleteTarget.category || 'this income'}" (${formatCurrency(deleteTarget.amount, currency)})? This action cannot be undone.`
            : ''
        }
        confirmLabel="Delete"
        cancelLabel="Cancel"
        variant="danger"
        loading={Boolean(deletingId)}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
};

export default Income;
