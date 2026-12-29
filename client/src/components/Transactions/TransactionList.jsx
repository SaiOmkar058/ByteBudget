import { FiEdit2, FiTrash2, FiInbox } from 'react-icons/fi';
import { TransactionIcon, LoadingState, EmptyState } from '../Common';
import { formatCurrency } from '../../utils/currency';
import { formatTransactionDate } from '../../utils/date';

const getBudgetTone = (budgetCategory) => {
  if (budgetCategory === 'Need') return 'need';
  if (budgetCategory === 'Want') return 'want';
  if (budgetCategory === 'Savings/Investment') return 'savings';
  return '';
};

const getBudgetLabel = (budgetCategory) => {
  if (budgetCategory === 'Savings/Investment') return 'Savings';
  return budgetCategory;
};

/**
 * Hybrid transaction ledger shared by Income, Expenses, and Transactions:
 * renders a structured table on wide desktop viewports and stacked cards on smaller screens.
 */
const TransactionList = ({
  transactions = [],
  currency = 'INR',
  loading = false,
  loadingMessage = 'Loading transactions...',
  emptyTitle = 'No transactions found',
  emptyDescription = 'Add a transaction to get started.',
  emptyIcon,
  emptyAction,
  showBudgetBadge = false,
  deletingId = null,
  onEdit,
  onDelete,
}) => {
  if (loading) {
    return (
      <div className="tx-surface-state">
        <LoadingState message={loadingMessage} />
      </div>
    );
  }

  if (transactions.length === 0) {
    return (
      <EmptyState
        icon={emptyIcon || <FiInbox size={24} aria-hidden="true" />}
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  return (
    <div className="tx-list-root">
      {/* Desktop Ledger Table */}
      <div className="tx-table-wrap">
        <table className="tx-table">
          <thead>
            <tr>
              <th scope="col" className="tx-th-main">Transaction</th>
              <th scope="col">Category</th>
              <th scope="col" className="tx-th-date">Date</th>
              <th scope="col" className="tx-th-amount">Amount</th>
              <th scope="col" className="tx-th-actions">Actions</th>
            </tr>
          </thead>
          <tbody>
            {transactions.map((txn) => {
              const id = txn._id || txn.id;
              const isIncome = txn.type === 'income';
              const description = txn.description?.trim() || 'No description';
              const isDeleting = deletingId === id;

              return (
                <tr key={id} className="tx-row">
                  <td className="tx-cell-main">
                    <div className="tx-main-inner">
                      <TransactionIcon type={txn.type} size="sm" />
                      <span className="tx-desc" title={description}>
                        {description}
                      </span>
                    </div>
                  </td>
                  <td className="tx-cell-category">
                    <div className="tx-badges">
                      <span className={`tx-badge ${isIncome ? 'tx-badge-income' : 'tx-badge-expense'}`}>
                        {txn.category || 'Uncategorized'}
                      </span>
                      {txn.subcategory && (
                        <span className="tx-badge tx-badge-neutral">{txn.subcategory}</span>
                      )}
                      {showBudgetBadge && !isIncome && txn.budgetCategory && (
                        <span className={`tx-badge tx-badge-budget-${getBudgetTone(txn.budgetCategory)}`}>
                          {getBudgetLabel(txn.budgetCategory)}
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="tx-cell-date tabular-nums">
                    {formatTransactionDate(txn.date, currency)}
                  </td>
                  <td className={`tx-cell-amount tabular-nums ${isIncome ? 'is-income' : 'is-expense'}`}>
                    {isIncome ? '+' : '-'}
                    {formatCurrency(txn.amount, currency)}
                  </td>
                  <td className="tx-cell-actions">
                    <div className="tx-row-actions">
                      <button
                        type="button"
                        className="tx-icon-btn tx-icon-btn-edit"
                        onClick={() => onEdit?.(txn)}
                        disabled={isDeleting}
                        aria-label={`Edit ${description}`}
                        title="Edit transaction"
                      >
                        <FiEdit2 size={16} aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="tx-icon-btn tx-icon-btn-delete"
                        onClick={() => onDelete?.(txn)}
                        disabled={isDeleting}
                        aria-label={`Delete ${description}`}
                        title="Delete transaction"
                      >
                        <FiTrash2 size={16} aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Tablet / Mobile Stacked Cards */}
      <div className="tx-cards-wrap">
        {transactions.map((txn) => {
          const id = txn._id || txn.id;
          const isIncome = txn.type === 'income';
          const description = txn.description?.trim() || 'No description';
          const isDeleting = deletingId === id;

          return (
            <article key={id} className="tx-mobile-card">
              <div className="tx-mobile-top">
                <div className="tx-mobile-identity">
                  <TransactionIcon type={txn.type} size="sm" />
                  <div className="tx-mobile-text">
                    <p className="tx-desc" title={description}>
                      {description}
                    </p>
                    <span className="tx-mobile-date tabular-nums">
                      {formatTransactionDate(txn.date, currency)}
                    </span>
                  </div>
                </div>
                <span className={`tx-mobile-amount tabular-nums ${isIncome ? 'is-income' : 'is-expense'}`}>
                  {isIncome ? '+' : '-'}
                  {formatCurrency(txn.amount, currency)}
                </span>
              </div>

              <div className="tx-mobile-bottom">
                <div className="tx-badges">
                  <span className={`tx-badge ${isIncome ? 'tx-badge-income' : 'tx-badge-expense'}`}>
                    {txn.category || 'Uncategorized'}
                  </span>
                  {txn.subcategory && (
                    <span className="tx-badge tx-badge-neutral">{txn.subcategory}</span>
                  )}
                  {showBudgetBadge && !isIncome && txn.budgetCategory && (
                    <span className={`tx-badge tx-badge-budget-${getBudgetTone(txn.budgetCategory)}`}>
                      {getBudgetLabel(txn.budgetCategory)}
                    </span>
                  )}
                </div>

                <div className="tx-row-actions">
                  <button
                    type="button"
                    className="tx-icon-btn tx-icon-btn-edit"
                    onClick={() => onEdit?.(txn)}
                    disabled={isDeleting}
                    aria-label={`Edit ${description}`}
                    title="Edit transaction"
                  >
                    <FiEdit2 size={16} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="tx-icon-btn tx-icon-btn-delete"
                    onClick={() => onDelete?.(txn)}
                    disabled={isDeleting}
                    aria-label={`Delete ${description}`}
                    title="Delete transaction"
                  >
                    <FiTrash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
};

export default TransactionList;
