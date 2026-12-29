import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { toast } from 'react-toastify';
import {
  FiArrowUp,
  FiArrowDown,
  FiPlus,
  FiSearch,
  FiTrendingUp,
  FiTrendingDown,
  FiDollarSign,
  FiDownload,
  FiUpload,
  FiFileText,
} from 'react-icons/fi';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import { PageHeader, CustomSelect, ConfirmModal } from '../components/Common';
import TransactionList from '../components/Transactions/TransactionList';
import { formatCurrency } from '../utils/currency';
import { exportTransactionsToCSV, parseTransactionsCSV } from '../utils/csv';
import { normalizeCategory } from '../utils/categories';
import '../styles/Transactions.css';

const Transactions = () => {
  const { user } = useAuth();
  const currency = user?.preferences?.currency || localStorage.getItem('currency') || 'INR';
  const navigate = useNavigate();
  const location = useLocation();
  const fileInputRef = useRef(null);

  const [transactions, setTransactions] = useState([]);
  const [filteredTransactions, setFilteredTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('all'); // all, income, expense
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [sortBy, setSortBy] = useState('date'); // date, amount, category
  const [sortOrder, setSortOrder] = useState('desc'); // asc, desc
  const [importing, setImporting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deletingId, setDeletingId] = useState(null);

  useEffect(() => {
    fetchTransactions();
  }, []);

  // Sync with URL search query param (e.g. from topbar search bar)
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const query = params.get('search') || '';
    setSearchTerm(query);
  }, [location.search]);

  const fetchTransactions = async () => {
    try {
      const response = await api.get('/transactions');
      const txns = Array.isArray(response.data) ? response.data : [];
      txns.sort((a, b) => (new Date(b.date).getTime() || 0) - (new Date(a.date).getTime() || 0));
      setTransactions(txns);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Error fetching transactions');
    } finally {
      setLoading(false);
    }
  };

  // Scope category options to the currently selected flow type
  const availableCategories = useMemo(() => {
    const cats = new Set();
    transactions.forEach((t) => {
      if (filter !== 'all' && t.type !== filter) return;
      if (t.category) cats.add(normalizeCategory(t.category, t.type));
    });
    return Array.from(cats).sort((a, b) => a.localeCompare(b));
  }, [transactions, filter]);

  // Reset category filter if changing flow type invalidates the selection
  useEffect(() => {
    if (categoryFilter !== 'all' && !availableCategories.includes(categoryFilter)) {
      setCategoryFilter('all');
    }
  }, [availableCategories, categoryFilter]);

  const filterAndSortTransactions = useCallback(() => {
    let filtered = [...transactions];

    if (filter !== 'all') {
      filtered = filtered.filter((txn) => txn.type === filter);
    }

    if (categoryFilter !== 'all') {
      filtered = filtered.filter(
        (txn) => normalizeCategory(txn.category, txn.type) === categoryFilter
      );
    }

    const query = searchTerm.trim().toLowerCase();
    if (query) {
      filtered = filtered.filter(
        (txn) =>
          (txn.description && txn.description.toLowerCase().includes(query)) ||
          (txn.category && txn.category.toLowerCase().includes(query)) ||
          (txn.subcategory && txn.subcategory.toLowerCase().includes(query))
      );
    }

    // Null-safe, stable sort comparator
    const direction = sortOrder === 'asc' ? 1 : -1;
    filtered.sort((a, b) => {
      let result = 0;

      if (sortBy === 'amount') {
        const aVal = Number(a.amount) || 0;
        const bVal = Number(b.amount) || 0;
        result = aVal - bVal;
      } else if (sortBy === 'category') {
        const aCat = normalizeCategory(a.category || '', a.type).toLowerCase();
        const bCat = normalizeCategory(b.category || '', b.type).toLowerCase();
        result = aCat.localeCompare(bCat);
      } else {
        const aTime = new Date(a.date).getTime();
        const bTime = new Date(b.date).getTime();
        const safeA = Number.isNaN(aTime) ? 0 : aTime;
        const safeB = Number.isNaN(bTime) ? 0 : bTime;
        result = safeA - safeB;
      }

      return result * direction;
    });

    setFilteredTransactions(filtered);
  }, [transactions, filter, categoryFilter, searchTerm, sortBy, sortOrder]);

  useEffect(() => {
    filterAndSortTransactions();
  }, [filterAndSortTransactions]);

  const handleEditTransaction = (transaction) => {
    const targetRoute = transaction.type === 'income' ? '/income' : '/expenses';
    navigate(targetRoute, { state: { editTransaction: transaction } });
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const id = deleteTarget._id || deleteTarget.id;
    setDeletingId(id);
    try {
      await api.delete(`/transactions/${id}`);
      setTransactions((prev) => prev.filter((txn) => (txn._id || txn.id) !== id));
      setDeleteTarget(null);
      toast.success('Transaction deleted successfully!');
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to delete transaction');
    } finally {
      setDeletingId(null);
    }
  };

  const handleExportCSV = () => {
    if (filteredTransactions.length === 0) {
      toast.info('No transactions to export.');
      return;
    }
    exportTransactionsToCSV(filteredTransactions, 'bytebudget-transactions.csv');
  };

  const handleImportCSV = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    setImporting(true);
    try {
      const text = await file.text();
      const importedData = parseTransactionsCSV(text);

      if (importedData.length === 0) {
        toast.error('No valid transactions found in CSV file');
        return;
      }

      const successfulImports = [];
      const failedImports = [];

      for (const transaction of importedData) {
        try {
          await api.post('/transactions', transaction);
          successfulImports.push(transaction);
        } catch (error) {
          failedImports.push({
            transaction,
            error: error.response?.data?.message || error.message,
          });
        }
      }

      if (successfulImports.length > 0) {
        toast.success(`Successfully imported ${successfulImports.length} transactions`);
        fetchTransactions();
      }

      if (failedImports.length > 0) {
        console.error('Failed imports:', failedImports);
        toast.error(
          `${failedImports.length} transactions failed to import. Check console for details.`
        );
      }
    } catch (error) {
      console.error('CSV import error:', error);
      toast.error('Failed to import CSV file');
    } finally {
      setImporting(false);
      event.target.value = '';
    }
  };

  const totalIncome = filteredTransactions
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const totalExpense = filteredTransactions
    .filter((t) => t.type === 'expense')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const netBalance = totalIncome - totalExpense;
  const hasActiveFilters = Boolean(searchTerm.trim()) || filter !== 'all' || categoryFilter !== 'all';

  return (
    <div className="tx-page">
      <PageHeader
        title="Transactions"
        subtitle="Track, search, filter, and manage all your cash flows in one place."
        actions={
          <div className="tx-header-actions">
            <button
              type="button"
              className="tx-action-trigger tx-action-primary"
              onClick={() => navigate('/income/add')}
            >
              <FiPlus size={16} aria-hidden="true" />
              <span>Add Income</span>
            </button>
            <button
              type="button"
              className="tx-action-trigger tx-action-secondary"
              onClick={() => navigate('/expenses/add')}
            >
              <FiPlus size={16} aria-hidden="true" />
              <span>Add Expense</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".csv"
              onChange={handleImportCSV}
              disabled={importing}
              className="tx-sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
            <button
              type="button"
              className="tx-action-trigger tx-action-secondary"
              onClick={() => fileInputRef.current?.click()}
              disabled={importing}
              aria-label={importing ? 'Importing CSV transactions' : 'Import transactions from CSV'}
            >
              <FiUpload size={16} aria-hidden="true" />
              <span>{importing ? 'Importing...' : 'Import CSV'}</span>
            </button>
            <button
              type="button"
              className="tx-action-trigger tx-action-secondary"
              onClick={handleExportCSV}
              disabled={filteredTransactions.length === 0}
              title={
                filteredTransactions.length === 0
                  ? 'No transactions to export'
                  : 'Export filtered transactions to CSV'
              }
            >
              <FiDownload size={16} aria-hidden="true" />
              <span>Export CSV</span>
            </button>
          </div>
        }
      />

      {/* Real-time summary cards */}
      <div className="tx-summary-grid">
        <div className="tx-summary-card is-income">
          <div className="tx-summary-icon" aria-hidden="true">
            <FiTrendingUp size={20} />
          </div>
          <div className="tx-summary-body">
            <span className="tx-summary-label">Filtered Income</span>
            <span className="tx-summary-value tabular-nums">
              {formatCurrency(totalIncome, currency)}
            </span>
          </div>
        </div>
        <div className="tx-summary-card is-expense">
          <div className="tx-summary-icon" aria-hidden="true">
            <FiTrendingDown size={20} />
          </div>
          <div className="tx-summary-body">
            <span className="tx-summary-label">Filtered Expense</span>
            <span className="tx-summary-value tabular-nums">
              {formatCurrency(totalExpense, currency)}
            </span>
          </div>
        </div>
        <div className="tx-summary-card is-balance">
          <div className="tx-summary-icon" aria-hidden="true">
            <FiDollarSign size={20} />
          </div>
          <div className="tx-summary-body">
            <span className="tx-summary-label">Net Balance</span>
            <span
              className={`tx-summary-value tabular-nums ${
                netBalance >= 0 ? 'is-income' : 'is-expense'
              }`}
            >
              {netBalance > 0 ? '+' : ''}
              {formatCurrency(netBalance, currency)}
            </span>
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="tx-filter-bar">
        <div className="tx-search-wrap">
          <FiSearch className="tx-search-icon" size={16} aria-hidden="true" />
          <input
            type="text"
            placeholder="Search description, category, or subcategory..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="tx-search-input"
            aria-label="Filter transactions"
          />
        </div>

        <div className="tx-filter-controls">
          <CustomSelect
            value={filter}
            onChange={setFilter}
            ariaLabel="Filter by transaction type"
            options={[
              { value: 'all', label: 'All Flow' },
              { value: 'income', label: 'Income Only' },
              { value: 'expense', label: 'Expenses Only' },
            ]}
          />

          {availableCategories.length > 0 && (
            <CustomSelect
              value={categoryFilter}
              onChange={setCategoryFilter}
              labelPrefix="Category"
              ariaLabel="Filter by category"
              align="right"
              options={[
                { value: 'all', label: 'All Categories' },
                ...availableCategories.map((cat) => ({ value: cat, label: cat })),
              ]}
            />
          )}

          <CustomSelect
            value={sortBy}
            onChange={setSortBy}
            ariaLabel="Sort transactions by"
            options={[
              { value: 'date', label: 'Sort by Date' },
              { value: 'amount', label: 'Sort by Amount' },
              { value: 'category', label: 'Sort by Category' },
            ]}
          />

          <button
            type="button"
            onClick={() => setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'))}
            className="tx-sort-btn"
            title={`Sort ${sortOrder === 'asc' ? 'Descending' : 'Ascending'}`}
            aria-label={`Sort ${sortOrder === 'asc' ? 'Descending' : 'Ascending'}`}
          >
            {sortOrder === 'asc' ? (
              <FiArrowUp size={17} aria-hidden="true" />
            ) : (
              <FiArrowDown size={17} aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Shared Hybrid Transaction List */}
      <TransactionList
        transactions={filteredTransactions}
        currency={currency}
        loading={loading}
        loadingMessage="Loading transactions..."
        emptyIcon={<FiFileText size={24} aria-hidden="true" />}
        emptyTitle="No transactions found"
        emptyDescription={
          hasActiveFilters
            ? 'Try adjusting your search query or active filters.'
            : 'Start by adding your first income or expense.'
        }
        emptyAction={
          !hasActiveFilters ? (
            <div className="tx-empty-actions">
              <button
                type="button"
                className="tx-action-trigger tx-action-primary"
                onClick={() => navigate('/income/add')}
              >
                <FiPlus size={16} aria-hidden="true" />
                <span>Add Income</span>
              </button>
              <button
                type="button"
                className="tx-action-trigger tx-action-secondary"
                onClick={() => navigate('/expenses/add')}
              >
                <FiPlus size={16} aria-hidden="true" />
                <span>Add Expense</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setSearchTerm('');
                setFilter('all');
                setCategoryFilter('all');
              }}
            >
              Clear Filters
            </button>
          )
        }
        showBudgetBadge
        deletingId={deletingId}
        onEdit={handleEditTransaction}
        onDelete={setDeleteTarget}
      />

      <ConfirmModal
        isOpen={Boolean(deleteTarget)}
        title="Delete Transaction"
        message={
          deleteTarget
            ? `Are you sure you want to delete "${deleteTarget.description?.trim() || deleteTarget.category || 'this transaction'}" (${formatCurrency(deleteTarget.amount, currency)})? This action cannot be undone.`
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

export default Transactions;
