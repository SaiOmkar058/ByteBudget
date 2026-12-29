import React from 'react';
import { FiTrendingUp, FiTrendingDown, FiCreditCard, FiTarget } from 'react-icons/fi';
import { formatCurrency } from '../../utils/currency';

const TYPE_CONFIG = {
  income: {
    Icon: FiTrendingUp,
    toneClass: 'is-income',
  },
  expense: {
    Icon: FiTrendingDown,
    toneClass: 'is-expense',
  },
  balance: {
    Icon: FiCreditCard,
    toneClass: 'is-balance',
  },
  budget: {
    Icon: FiTarget,
    toneClass: 'is-budget',
  },
};

export const StatsCard = ({ type = 'income', title, value = 0, currency = 'INR', change }) => {
  const { Icon, toneClass } = TYPE_CONFIG[type] || TYPE_CONFIG.income;
  const formattedValue =
    value === null || value === undefined ? '—' : formatCurrency(value, currency);

  return (
    <div className={`stat-card ${type}-card`}>
      <div className={`stat-icon ${toneClass}`} aria-hidden="true">
        <Icon size={24} />
      </div>
      <div className="stat-content">
        <p className="stat-label">{title}</p>
        <p className="stat-value tabular-nums">{formattedValue}</p>
        {change !== undefined && (
          <div className="stat-change">
            <span className={change >= 0 ? 'positive-change' : 'negative-change'}>
              {change >= 0 ? '↑' : '↓'} {Math.abs(change)}%
            </span>
            <span>vs last month</span>
          </div>
        )}
      </div>
    </div>
  );
};

export default StatsCard;
