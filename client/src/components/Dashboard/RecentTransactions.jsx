import React from 'react';
import { useNavigate } from 'react-router-dom';
import { FiInbox, FiArrowRight } from 'react-icons/fi';
import { TransactionIcon } from '../Common';
import { formatCurrency } from '../../utils/currency';
import { formatTransactionDate } from '../../utils/date';

export const RecentTransactions = ({ transactions = [], currency = 'INR' }) => {
  const navigate = useNavigate();

  if (transactions.length === 0) {
    return (
      <div className="recent-transactions">
        <div className="section-header">
          <h3 className="section-title recent-title">Recent Transactions</h3>
        </div>
        <div className="empty-state recent-empty-state">
          <div className="empty-icon">
            <FiInbox size={28} aria-hidden="true" />
          </div>
          <p className="empty-text">No recent transactions found</p>
        </div>
      </div>
    );
  }

  return (
    <div className="recent-transactions">
      <div className="section-header">
        <h3 className="section-title recent-title">Recent Transactions</h3>
        <button type="button" className="btn-link" onClick={() => navigate('/transactions')}>
          <span>View All</span>
          <FiArrowRight size={14} aria-hidden="true" />
        </button>
      </div>
      <div className="transactions-list">
        {transactions.map((transaction) => {
          const capitalizedDescription = transaction.description
            ? transaction.description.charAt(0).toUpperCase() + transaction.description.slice(1)
            : transaction.category || 'Transaction';

          const formattedDate = formatTransactionDate(transaction.date, currency);

          const isIncome = transaction.type === 'income';
          const categoryLabel = transaction.subcategory
            ? `${transaction.category} · ${transaction.subcategory}`
            : transaction.category;

          return (
            <div key={transaction._id || transaction.id} className="transaction-item">
              <TransactionIcon type={transaction.type} />
              <div className="transaction-details">
                <p className="transaction-description" title={capitalizedDescription}>
                  {capitalizedDescription}
                </p>
                <div className="transaction-meta">
                  <span className="transaction-category" title={categoryLabel}>
                    {transaction.category}
                  </span>
                  <span className="transaction-date-inline">{formattedDate}</span>
                </div>
              </div>
              <span className={`transaction-amount tabular-nums ${isIncome ? 'income' : 'expense'}`}>
                {isIncome ? '+' : '-'}{formatCurrency(transaction.amount, currency)}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default RecentTransactions;
