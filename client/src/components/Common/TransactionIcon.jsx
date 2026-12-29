import { FiArrowDownLeft, FiArrowUpRight } from 'react-icons/fi';

/**
 * Shared transaction direction icon with fixed square container and semantic light/dark styling.
 */
const TransactionIcon = ({ type = 'expense', size = 'md', className = '' }) => {
  const isIncome = type === 'income';
  const iconSize = size === 'sm' ? 16 : 18;
  const classes = [
    'bb-txn-icon',
    `bb-txn-icon-${size}`,
    isIncome ? 'bb-txn-icon-income' : 'bb-txn-icon-expense',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <span
      className={classes}
      aria-hidden="true"
      title={isIncome ? 'Income' : 'Expense'}
    >
      {isIncome ? (
        <FiArrowDownLeft size={iconSize} strokeWidth={2} />
      ) : (
        <FiArrowUpRight size={iconSize} strokeWidth={2} />
      )}
    </span>
  );
};

export default TransactionIcon;
