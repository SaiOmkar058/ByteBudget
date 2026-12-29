import { useState, useEffect, useCallback, useRef } from 'react';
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
  EXPENSE_CATEGORIES,
  getSubcategories,
  getDefaultBudgetCategory,
  normalizeCategory,
} from '../utils/categories';
import '../styles/Transactions.css';

const buildInitialForm = () => ({
  amount: '',
  category: 'Food & Dining',
  subcategory: '',
  description: '',
  date: getLocalDateInputValue(),
  budgetCategory: 'Need',
});

const sortByDateDesc = (list) =>
  [...list].sort((a, b) => {
    const aTime = new Date(a.date).getTime() || 0;
    const bTime = new Date(b.date).getTime() || 0;
    return bTime - aTime;
  });

const Expenses = () => {
  const { user } = useAuth();
  const currency = user?.preferences?.currency || localStorage.getItem('currency') || 'INR';
  const location = useLocation();
  const budgetManuallySetRef = useRef(false);

  const [formData, setFormData] = useState(buildInitialForm);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  const handleEdit = useCallback((expense) => {
    const normalizedCat = normalizeCategory(expense.category, 'expense');
    budgetManuallySetRef.current = Boolean(expense.budgetCategory);
    setFormData({
      amount: expense.amount ?? '',
      category: normalizedCat,
      subcategory: expense.subcategory || '',
      description: expense.description || '',
      date: toDateInputValue(expense.date),
      budgetCategory:
        expense.budgetCategory || getDefaultBudgetCategory(normalizedCat, expense.subcategory),
    });
    setEditingId(expense._id || expense.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    fetchExpenses();
  }, []);

  useEffect(() => {
    if (location.state?.editTransaction?.type === 'expense') {
      handleEdit(location.state.editTransaction);
      window.history.replaceState({}, document.title);
    }
  }, [location.state, handleEdit]);

  const fetchExpenses = async () => {
    try {
      const res = await api.get('/transactions');
      const rows = Array.isArray(res.data) ? res.data : [];
      setExpenses(sortByDateDesc(rows.filter((txn) => txn.type === 'expense')));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to fetch expenses');
    } finally {
      setLoading(false);
    }
  };

  const handleCategoryChange = (newCategory) => {
    const availableSubs = getSubcategories(newCategory, 'expense');
    setFormData((prev) => {
      const nextSub = availableSubs.includes(prev.subcategory) ? prev.subcategory : '';
      const nextBudget = budgetManuallySetRef.current
        ? prev.budgetCategory
        : getDefaultBudgetCategory(newCategory, nextSub);
      return {
        ...prev,
        category: newCategory,
        subcategory: nextSub,
        budgetCategory: nextBudget,
      };
    });
  };

  const handleBudgetCategoryChange = (val) => {
    budgetManuallySetRef.current = true;
    setFormData((prev) => ({ ...prev, budgetCategory: val }));
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const resetForm = () => {
    budgetManuallySetRef.current = false;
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
        type: 'expense',
        amount: amountNum,
      };

      if (editingId) {
        const res = await api.put(`/transactions/${editingId}`, payload);
        setExpenses((prev) =>
          sortByDateDesc(prev.map((exp) => ((exp._id || exp.id) === editingId ? res.data : exp)))
        );
        toast.success('Expense updated successfully!');
      } else {
        const res = await api.post('/transactions', payload);
        setExpenses((prev) => sortByDateDesc([res.data, ...prev]));
        toast.success('Expense added successfully!');
      }

      resetForm();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save expense');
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
      setExpenses((prev) => prev.filter((exp) => (exp._id || exp.id) !== id));
      if (editingId === id) {
        resetForm();
      }
      setDeleteTarget(null);
      toast.success('Expense deleted successfully!');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete expense');
    } finally {
      setDeletingId(null);
    }
  };

  const currentSubcategories = getSubcategories(formData.category, 'expense');
  const totalExpenses = expenses.reduce((sum, exp) => sum + (Number(exp.amount) || 0), 0);
  const symbol = getCurrencySymbol(currency);

  return (
    <div className="tx-page">
      <PageHeader
        title="Expenses"
        subtitle="Track everyday spending, bills, subscriptions, and investments."
        badge={
          <span className="tx-header-pill is-expense tabular-nums">
            Total: {formatCurrency(totalExpenses, currency)}
          </span>
        }
      />

      <div className="tx-entry-grid">
        {/* Left: Sticky Add/Edit Form */}
        <section className="tx-card tx-card-sticky">
          <div className="tx-card-header">
            <div>
              <h2 className="tx-card-title">
                {editingId ? 'Edit Expense' : 'Add Expense'}
              </h2>
              <p className="tx-card-subtitle">
                {editingId
                  ? 'Update details and save your changes.'
                  : 'Log a new outgoing transaction or investment.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="tx-form">
            <div className="form-group">
              <label htmlFor="expense-amount" className="form-label">
                Amount ({symbol}) *
              </label>
              <div className="tx-currency-input">
                <span className="tx-currency-prefix" aria-hidden="true">
                  {symbol}
                </span>
                <input
                  id="expense-amount"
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
              <label htmlFor="expense-category" className="form-label">
                Category *
              </label>
              <CustomSelect
                id="expense-category"
                value={formData.category}
                onChange={handleCategoryChange}
                options={EXPENSE_CATEGORIES.map((cat) => ({
                  value: cat.name,
                  label: cat.name,
                }))}
                className="bb-select-full"
              />
            </div>

            {currentSubcategories.length > 0 && (
              <div className="form-group">
                <label htmlFor="expense-subcategory" className="form-label">
                  Subcategory <span className="tx-optional-label">(Optional)</span>
                </label>
                <CustomSelect
                  id="expense-subcategory"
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
              <label htmlFor="expense-description" className="form-label">
                Description <span className="tx-optional-label">(Optional)</span>
              </label>
              <input
                type="text"
                id="expense-description"
                name="description"
                className="form-input"
                value={formData.description}
                onChange={handleChange}
                placeholder="What did you spend on?"
              />
            </div>

            <div className="form-group">
              <label htmlFor="expense-budget-category" className="form-label">
                Budget Rule Category
              </label>
              <CustomSelect
                id="expense-budget-category"
                value={formData.budgetCategory}
                onChange={handleBudgetCategoryChange}
                options={[
                  { value: '', label: 'Not categorized' },
                  { value: 'Need', label: 'Need (50% target)' },
                  { value: 'Want', label: 'Want (30% target)' },
                  { value: 'Savings/Investment', label: 'Savings / Investment (20% target)' },
                ]}
                className="bb-select-full"
              />
              <p className="tx-field-hint">
                Investments automatically default to Savings / Investment unless overridden.
              </p>
            </div>

            <div className="form-group">
              <label htmlFor="expense-date" className="form-label">
                Date *
              </label>
              <DatePicker
                id="expense-date"
                name="date"
                value={formData.date}
                onChange={(val) => setFormData((prev) => ({ ...prev, date: val }))}
                currency={currency}
                required
                ariaLabel="Expense date"
              />
            </div>

            <div className="tx-form-actions">
              <button
                id="submit-expense"
                name="submit-expense"
                type="submit"
                className={`btn btn-primary btn-full ${submitting ? 'btn-loading' : ''}`}
                disabled={submitting}
              >
                {editingId ? <FiEdit3 size={16} aria-hidden="true" /> : <FiPlus size={16} aria-hidden="true" />}
                <span>{editingId ? 'Update Expense' : 'Add Expense'}</span>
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

        {/* Right: Hybrid Expenses Ledger */}
        <section className="tx-card tx-entry-list-card">
          <div className="tx-card-header">
            <div>
              <h2 className="tx-card-title">Recent Expenses</h2>
              <p className="tx-card-subtitle">Sorted newest first by transaction date.</p>
            </div>
            <span className="tx-count-pill tabular-nums">
              {expenses.length} {expenses.length === 1 ? 'entry' : 'entries'}
            </span>
          </div>

          <TransactionList
            transactions={expenses}
            currency={currency}
            loading={loading}
            loadingMessage="Loading expenses..."
            emptyIcon={<FiInbox size={24} aria-hidden="true" />}
            emptyTitle="No expenses recorded yet"
            emptyDescription="Use the form to add your first expense or investment."
            showBudgetBadge
            deletingId={deletingId}
            onEdit={handleEdit}
            onDelete={setDeleteTarget}
          />
        </section>
      </div>

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Expense"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.description?.trim() || deleteTarget.category || 'this expense'}" (${formatCurrency(deleteTarget.amount, currency)})? This action cannot be undone.`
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

export default Expenses;
