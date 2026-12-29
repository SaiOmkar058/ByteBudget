import { FiShoppingBag, FiBarChart2, FiPieChart, FiShield } from 'react-icons/fi';
import '../../styles/Auth.css';

const CHART_BARS = [
  { id: 'bar-1', height: '42%', active: false },
  { id: 'bar-2', height: '68%', active: false },
  { id: 'bar-3', height: '54%', active: false },
  { id: 'bar-4', height: '90%', active: true },
  { id: 'bar-5', height: '64%', active: false },
  { id: 'bar-6', height: '78%', active: false },
  { id: 'bar-7', height: '50%', active: false },
];

const AuthPreview = () => {
  return (
    <div className="auth-preview">
      <div className="auth-preview-header">
        <h2 className="auth-preview-title">Clear insight into every rupee</h2>
        <p className="auth-preview-desc">
          Track spending, manage budgets, and review monthly trends in one clean dashboard.
        </p>
      </div>

      <div className="auth-mock-card" role="region" aria-label="Illustrative dashboard sample">
        <div className="auth-mock-head">
          <p className="auth-mock-heading">Snapshot</p>
          <span className="auth-sample-pill">Illustrative sample data</span>
        </div>

        <div className="auth-mock-grid">
          <div className="auth-mock-stat">
            <span className="auth-mock-label">Balance</span>
            <span className="auth-mock-value tabular-nums">₹12,550</span>
            <span className="auth-mock-trend">Sample net</span>
          </div>
          <div className="auth-mock-stat">
            <span className="auth-mock-label">Budget</span>
            <span className="auth-mock-value tabular-nums">₹35,000</span>
            <div className="auth-mock-progress-track" aria-hidden="true">
              <div className="auth-mock-progress-fill" />
            </div>
            <span className="auth-mock-sub">65% used (sample)</span>
          </div>
        </div>

        <div className="auth-mock-chart" aria-hidden="true">
          {CHART_BARS.map((bar) => (
            <div
              key={bar.id}
              className={`auth-mock-bar ${bar.active ? 'is-active' : ''}`}
              style={{ height: bar.height }}
            />
          ))}
        </div>

        <div className="auth-mock-tx">
          <span className="auth-mock-tx-icon" aria-hidden="true">
            <FiShoppingBag size={16} />
          </span>
          <div className="auth-mock-tx-info">
            <span className="auth-mock-tx-name">Groceries</span>
            <span className="auth-mock-tx-date">Sample expense</span>
          </div>
          <span className="auth-mock-tx-amt tabular-nums">-₹1,840</span>
        </div>
      </div>

      <div className="auth-preview-pills">
        <span className="auth-feature-pill">
          <FiBarChart2 size={14} aria-hidden="true" />
          Reports
        </span>
        <span className="auth-feature-pill">
          <FiPieChart size={14} aria-hidden="true" />
          50/30/20
        </span>
        <span className="auth-feature-pill">
          <FiShield size={14} aria-hidden="true" />
          JWT auth
        </span>
      </div>
    </div>
  );
};

export default AuthPreview;
