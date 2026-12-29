import React from 'react';
import { FiHome, FiFilm, FiTrendingUp, FiInfo } from 'react-icons/fi';
import { formatCurrency } from '../../utils/currency';
import { parseLocalDate } from '../../utils/date';

/**
 * BudgetGauge — 50/30/20 Rule Circular Ring Visualizer
 *
 * Renders three concentric SVG rings for Needs (50%), Wants (30%),
 * and Savings (20%). Displays monthly income cleanly below the rings
 * so large values / multi-char currency codes never overlap inner strokes.
 */

const RULES = [
  {
    key: 'needs',
    label: 'Needs',
    target: 0.5,
    color: '#dc2626',
    track: 'rgba(220, 38, 38, 0.14)',
    icon: FiHome,
  },
  {
    key: 'wants',
    label: 'Wants',
    target: 0.3,
    color: '#d97706',
    track: 'rgba(217, 119, 6, 0.14)',
    icon: FiFilm,
  },
  {
    key: 'savings',
    label: 'Savings',
    target: 0.2,
    color: '#059669',
    track: 'rgba(5, 150, 105, 0.14)',
    icon: FiTrendingUp,
  },
];

function Ring({ cx, cy, r, strokeWidth, trackColor, fillColor, percent }) {
  const circumference = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(percent / 100, 1));
  const fillOffset = circumference * (1 - clamped);
  return (
    <g>
      <circle cx={cx} cy={cy} r={r} fill="none" stroke={trackColor} strokeWidth={strokeWidth} />
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="none"
        stroke={fillColor}
        strokeWidth={strokeWidth}
        strokeDasharray={circumference}
        strokeDashoffset={fillOffset}
        strokeLinecap="round"
        transform={`rotate(-90 ${cx} ${cy})`}
        style={{ transition: 'stroke-dashoffset 0.8s cubic-bezier(0.4, 0, 0.2, 1)' }}
      />
    </g>
  );
}

const BudgetGauge = ({ transactions = [], currency = 'INR' }) => {
  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();

  const monthTxns = transactions.filter((t) => {
    const d = parseLocalDate(t?.date);
    if (!d) return false;
    return d.getMonth() === currentMonth && d.getFullYear() === currentYear;
  });

  const totalIncome = monthTxns
    .filter((t) => t.type === 'income')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const hasIncome = totalIncome > 0;

  const needsSpent = monthTxns
    .filter((t) => t.type === 'expense' && t.budgetCategory === 'Need')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const wantsSpent = monthTxns
    .filter((t) => t.type === 'expense' && t.budgetCategory === 'Want')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const savingsSpent = monthTxns
    .filter((t) => t.type === 'expense' && t.budgetCategory === 'Savings/Investment')
    .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

  const spentMap = {
    needs: needsSpent,
    wants: wantsSpent,
    savings: savingsSpent,
  };

  // Never leak a divide-by-zero sentinel (`1`) into UI target amounts!
  const targetMap = {
    needs: hasIncome ? totalIncome * 0.5 : 0,
    wants: hasIncome ? totalIncome * 0.3 : 0,
    savings: hasIncome ? totalIncome * 0.2 : 0,
  };

  const percentMap = {
    needs: hasIncome && targetMap.needs > 0 ? (needsSpent / targetMap.needs) * 100 : 0,
    wants: hasIncome && targetMap.wants > 0 ? (wantsSpent / targetMap.wants) * 100 : 0,
    savings: hasIncome && targetMap.savings > 0 ? (savingsSpent / targetMap.savings) * 100 : 0,
  };

  const size = 216;
  const cx = size / 2;
  const cy = size / 2;
  const rings = [
    { r: 90, strokeWidth: 15 },
    { r: 68, strokeWidth: 15 },
    { r: 46, strokeWidth: 15 },
  ];

  return (
    <div className="budget-gauge-card">
      <div className="budget-gauge-header">
        <h3 className="budget-gauge-title">50 · 30 · 20 Budget Rule</h3>
        {!hasIncome && (
          <span className="budget-gauge-no-income-badge">No income logged this month</span>
        )}
      </div>

      <div className="budget-gauge-body">
        {/* SVG Rings + Overflow-safe readout underneath */}
        <div className="budget-gauge-svg-wrap">
          <svg
            width={size}
            height={size}
            viewBox={`0 0 ${size} ${size}`}
            aria-hidden="true"
            className="budget-gauge-svg"
          >
            {RULES.map((rule, i) => (
              <Ring
                key={rule.key}
                cx={cx}
                cy={cy}
                r={rings[i].r}
                strokeWidth={rings[i].strokeWidth}
                trackColor={rule.track}
                fillColor={rule.color}
                percent={percentMap[rule.key]}
              />
            ))}
            <text x={cx} y={cy + 4} textAnchor="middle" className="gauge-center-label">
              {hasIncome ? '50/30/20' : '—'}
            </text>
          </svg>
          <div className="gauge-income-caption">
            <span className="gauge-income-caption-label">
              {hasIncome ? 'This Month Income' : 'No Income Logged'}
            </span>
            <span className="gauge-income-caption-value tabular-nums">
              {hasIncome ? formatCurrency(totalIncome, currency) : '—'}
            </span>
          </div>
        </div>

        {/* Breakdown list */}
        <div className="budget-gauge-breakdown">
          {RULES.map((rule) => {
            const Icon = rule.icon;
            const rawPct = percentMap[rule.key];
            const pct = Math.min(rawPct, 999);
            const spent = spentMap[rule.key];
            const target = targetMap[rule.key];
            const isOver = hasIncome && rawPct > 100;

            return (
              <div key={rule.key} className="gauge-row">
                <div className="gauge-row-left">
                  <span
                    className={`gauge-rule-icon is-${rule.key}`}
                    aria-hidden="true"
                  >
                    <Icon size={16} />
                  </span>
                  <div className="gauge-row-text">
                    <p className="gauge-row-label">{rule.label}</p>
                    <p className="gauge-row-sub tabular-nums">
                      {formatCurrency(spent, currency)} /{' '}
                      {formatCurrency(Math.round(target), currency)}
                    </p>
                  </div>
                </div>
                <div className="gauge-row-right">
                  <span
                    className={`gauge-pct-badge ${
                      !hasIncome ? 'is-neutral' : isOver ? 'is-over' : 'is-ok'
                    } tabular-nums`}
                  >
                    {hasIncome ? `${pct.toFixed(0)}%` : '—'}
                  </span>
                  {isOver && <span className="gauge-over-tag">Over</span>}
                </div>
              </div>
            );
          })}

          {!hasIncome && (
            <p className="gauge-tip">
              <FiInfo size={15} aria-hidden="true" />
              <span>Log income for this month to see your 50/30/20 budget breakdown.</span>
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default BudgetGauge;
