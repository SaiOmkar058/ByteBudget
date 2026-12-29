import { useState, useEffect } from 'react';
import { useAuth } from '../hooks/useAuth';
import { useNavigate } from 'react-router-dom';
import {
  FiSun,
  FiArrowDownLeft,
  FiArrowUpRight,
  FiBarChart2,
  FiSettings,
  FiAlertTriangle,
  FiInfo,
  FiInbox,
} from 'react-icons/fi';
import api from '../services/api';
import { EmptyState } from '../components/Common';
import { StatsCard } from '../components/Dashboard/StatsCard';
import { RecentTransactions } from '../components/Dashboard/RecentTransactions';
import { ExpenseChart } from '../components/Dashboard/ExpenseChart';
import BudgetGauge from '../components/Dashboard/BudgetGauge';
import { getCategoryDetails, normalizeCategory } from '../utils/categories';
import { formatCurrency } from '../utils/currency';
import { parseLocalDate } from '../utils/date';
import '../styles/Dashboard.css';

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Build chart data object for a list of {label, income, expenses} points.
 * Handles year-boundary correctly since labels and data are built together.
 */
function buildChartData(points) {
  return {
    labels: points.map((p) => p.label),
    income: points.map((p) => p.income),
    expenses: points.map((p) => p.expenses),
  };
}

/**
 * Aggregate transactions into monthly buckets for a given year.
 * Returns 12 data points (Jan–Dec).
 */
function aggregateByYear(transactions, year) {
  const points = MONTH_NAMES.map((label) => ({ label, income: 0, expenses: 0 }));
  transactions.forEach((t) => {
    const d = parseLocalDate(t?.date);
    if (!d || d.getFullYear() !== year) return;
    const idx = d.getMonth();
    const amt = Number(t.amount) || 0;
    if (t.type === 'income') points[idx].income += amt;
    else if (t.type === 'expense') points[idx].expenses += amt;
  });
  return points;
}

/**
 * Calculate chart data based on the selected period.
 * Correctly handles year boundaries for "Last 6 Months" and "All Time".
 */
function calculateChartData(transactions, period) {
  const now = new Date();
  const thisYear = now.getFullYear();
  const thisMonth = now.getMonth(); // 0-indexed

  switch (period) {
    case 'this-month': {
      // Daily buckets for the current month
      const daysInMonth = new Date(thisYear, thisMonth + 1, 0).getDate();
      const points = Array.from({ length: daysInMonth }, (_, i) => ({
        label: String(i + 1),
        income: 0,
        expenses: 0,
      }));
      transactions.forEach((t) => {
        const d = parseLocalDate(t?.date);
        if (d && d.getFullYear() === thisYear && d.getMonth() === thisMonth) {
          const day = d.getDate() - 1; // 0-indexed
          const amt = Number(t.amount) || 0;
          if (t.type === 'income') points[day].income += amt;
          else if (t.type === 'expense') points[day].expenses += amt;
        }
      });
      return buildChartData(points);
    }

    case 'last-6-months': {
      // 6 months going backwards from current month, crossing year boundary correctly
      const points = [];
      for (let i = 5; i >= 0; i--) {
        // Subtract i months from current date
        let m = thisMonth - i;
        let y = thisYear;
        if (m < 0) {
          m += 12;
          y -= 1;
        }
        points.push({ label: `${MONTH_NAMES[m]} '${String(y).slice(-2)}`, income: 0, expenses: 0, month: m, year: y });
      }
      transactions.forEach((t) => {
        const d = parseLocalDate(t?.date);
        if (!d) return;
        const tYear = d.getFullYear();
        const tMonth = d.getMonth();
        const pt = points.find((p) => p.month === tMonth && p.year === tYear);
        if (!pt) return;
        const amt = Number(t.amount) || 0;
        if (t.type === 'income') pt.income += amt;
        else if (t.type === 'expense') pt.expenses += amt;
      });
      return buildChartData(points);
    }

    case 'this-year':
      return buildChartData(aggregateByYear(transactions, thisYear));

    case 'last-year':
      return buildChartData(aggregateByYear(transactions, thisYear - 1));

    case 'all-time': {
      // Find earliest valid transaction and create monthly buckets through now
      const validDates = transactions
        .map((t) => parseLocalDate(t?.date))
        .filter(Boolean);
      if (!validDates.length) return buildChartData([]);
      const earliest = new Date(Math.min(...validDates.map((d) => d.getTime())));
      const points = [];
      let y = earliest.getFullYear();
      let m = earliest.getMonth();
      while (y < thisYear || (y === thisYear && m <= thisMonth)) {
        points.push({ label: `${MONTH_NAMES[m]} '${String(y).slice(-2)}`, income: 0, expenses: 0, month: m, year: y });
        m++;
        if (m > 11) { m = 0; y++; }
      }
      transactions.forEach((t) => {
        const d = parseLocalDate(t?.date);
        if (!d) return;
        const pt = points.find((p) => p.month === d.getMonth() && p.year === d.getFullYear());
        if (!pt) return;
        const amt = Number(t.amount) || 0;
        if (t.type === 'income') pt.income += amt;
        else if (t.type === 'expense') pt.expenses += amt;
      });
      return buildChartData(points);
    }

    default:
      return buildChartData(aggregateByYear(transactions, thisYear));
  }
}

const Dashboard = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const currency = user?.preferences?.currency || localStorage.getItem('currency') || 'INR';
  const rawStoredBudget =
    user?.preferences && Object.prototype.hasOwnProperty.call(user.preferences, 'monthlyBudget')
      ? user.preferences.monthlyBudget
      : localStorage.getItem('monthlyBudget');
  const monthlyBudget =
    rawStoredBudget === null || rawStoredBudget === undefined || rawStoredBudget === ''
      ? null
      : Number.isFinite(Number(rawStoredBudget))
        ? Number(rawStoredBudget)
        : null;

  const [allTransactions, setAllTransactions] = useState([]);
  const [recentTransactions, setRecentTransactions] = useState([]);
  const [stats, setStats] = useState({
    totalIncome: 0,
    totalExpenses: 0,
    balance: 0,
  });
  const [spendingByCategory, setSpendingByCategory] = useState([]);
  const [budgetAlerts, setBudgetAlerts] = useState([]);
  const [chartPeriod, setChartPeriod] = useState('this-year');

  useEffect(() => {
    const fetchDashboardData = async () => {
      try {
        const txRes = await api.get('/transactions');
        const transactions = Array.isArray(txRes.data) ? txRes.data : [];
        transactions.sort((a, b) => {
          const aTime = parseLocalDate(a?.date)?.getTime() || 0;
          const bTime = parseLocalDate(b?.date)?.getTime() || 0;
          return bTime - aTime;
        });

        setAllTransactions(transactions);
        setRecentTransactions(transactions.slice(0, 5));

        const totalIncome = transactions
          .filter((t) => t.type === 'income')
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);
        const totalExpenses = transactions
          .filter((t) => t.type === 'expense')
          .reduce((sum, t) => sum + (Number(t.amount) || 0), 0);

        setStats({
          totalIncome,
          totalExpenses,
          balance: totalIncome - totalExpenses,
        });

        const categoryMap = new Map();
        transactions
          .filter((t) => t.type === 'expense')
          .forEach((t) => {
            if (!t.category) return;
            const norm = normalizeCategory(t.category, 'expense');
            categoryMap.set(norm, (categoryMap.get(norm) || 0) + (Number(t.amount) || 0));
          });
        setSpendingByCategory(
          Array.from(categoryMap.entries())
            .map(([category, amount]) => ({ category, amount }))
            .sort((a, b) => b.amount - a.amount)
        );

        try {
          const statsRes = await api.get('/transactions/budget-stats');
          if (statsRes.data?.warnings) {
            setBudgetAlerts(statsRes.data.warnings);
          }
        } catch {
          // budget-stats is optional
        }
      } catch (error) {
        console.error('Error fetching dashboard data:', error);
      }
    };
    fetchDashboardData();
  }, []);

  const chartData = calculateChartData(allTransactions, chartPeriod);

  return (
    <div className="dashboard">
      <div className="dashboard-welcome">
        <div className="welcome-badge" aria-hidden="true">
          <FiSun size={20} strokeWidth={2} />
        </div>
        <div className="welcome-text">
          <h2>Welcome back, {user?.name || 'User'}</h2>
          <p className="welcome-subtitle">Here's what's happening with your finances today.</p>
        </div>
      </div>

      <div className="dashboard-main">
        {/* Stats Cards */}
        <div className="stats-grid">
          <StatsCard type="income" title="Total Income" value={stats.totalIncome} currency={currency} />
          <StatsCard type="expense" title="Total Expenses" value={stats.totalExpenses} currency={currency} />
          <StatsCard type="balance" title="Current Balance" value={stats.balance} currency={currency} />
          <StatsCard type="budget" title="Monthly Budget" value={monthlyBudget} currency={currency} />
        </div>

        {/* Quick Actions */}
        <div className="quick-actions">
          <h2 className="section-title">Quick Actions</h2>
          <div className="actions-grid">
            <button
              type="button"
              onClick={() => navigate('/income/add')}
              className="quick-action-btn income-action"
            >
              <div className="action-icon income-icon" aria-hidden="true">
                <FiArrowDownLeft size={24} />
              </div>
              <span className="action-text">Add Income</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/expenses/add')}
              className="quick-action-btn expense-action"
            >
              <div className="action-icon expense-icon" aria-hidden="true">
                <FiArrowUpRight size={24} />
              </div>
              <span className="action-text">Add Expense</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/reports')}
              className="quick-action-btn"
            >
              <div className="action-icon reports-icon" aria-hidden="true">
                <FiBarChart2 size={24} />
              </div>
              <span className="action-text">View Reports</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/settings')}
              className="quick-action-btn"
            >
              <div className="action-icon settings-icon" aria-hidden="true">
                <FiSettings size={24} />
              </div>
              <span className="action-text">Settings</span>
            </button>
          </div>
        </div>

        {/* Main Content Grid */}
        <div className="dashboard-content-grid">
          {/* Chart Section */}
          <div className="dashboard-chart-slot">
            <ExpenseChart
              data={chartData}
              selectedPeriod={chartPeriod}
              onPeriodChange={setChartPeriod}
              currency={currency}
            />
          </div>

          {/* Recent Transactions */}
          <RecentTransactions transactions={recentTransactions} currency={currency} />
        </div>

        {/* 50-30-20 Budget Gauge */}
        <div className="dashboard-gauge-row">
          <BudgetGauge transactions={allTransactions} currency={currency} />
          {budgetAlerts.length > 0 && (
            <section
              className="budget-alerts-card"
              role="status"
              aria-live="polite"
              aria-label="Budget alerts"
            >
              <h3 className="budget-alerts-title">Budget Alerts</h3>
              <div className="budget-alerts-list">
                {budgetAlerts.map((alert, idx) => {
                  const isNeed = alert?.category === 'Need';
                  const AlertIcon = isNeed ? FiAlertTriangle : FiInfo;
                  return (
                    <div
                      key={`${alert?.category || 'alert'}-${idx}`}
                      className={`budget-alert-item ${isNeed ? 'warning' : 'info'}`}
                    >
                      <AlertIcon size={16} aria-hidden="true" />
                      <div className="budget-alert-body">
                        {alert?.category && (
                          <span className="budget-alert-category">{alert.category}</span>
                        )}
                        <span>{alert?.message}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        {/* Spending by Category */}
        <div className="spending-overview">
          <div className="section-header">
            <h2 className="section-title">Spending by Category</h2>
            <button type="button" className="btn-link" onClick={() => navigate('/reports')}>
              View All
            </button>
          </div>

          {spendingByCategory && spendingByCategory.length > 0 ? (
            <div className="spending-grid">
              {spendingByCategory.map((item) => {
                const { icon, gradient, color } = getCategoryDetails(item.category);
                const percentage = stats.totalExpenses > 0
                  ? (item.amount / stats.totalExpenses) * 100
                  : 0;
                return (
                  <div key={item.category} className="spending-card">
                    <div className="spending-card-header">
                      <div className="spending-card-title">
                        <span className="category-emoji" style={{ backgroundColor: `${color}15`, color }}>
                          {icon}
                        </span>
                        <span className="category-name">{item.category}</span>
                      </div>
                      <span className="category-percent">{percentage.toFixed(0)}%</span>
                    </div>
                    <div className="spending-card-amount">{formatCurrency(item.amount, currency)}</div>
                    <div className="progress-bar">
                      <div
                        className="progress-fill"
                        style={{
                          width: `${percentage}%`,
                          background: gradient,
                          boxShadow: `0 2px 6px ${color}30`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={<FiInbox size={24} aria-hidden="true" />}
              title="No spending data yet"
              description="Add an expense to see how your spending breaks down by category."
              action={
                <button
                  type="button"
                  onClick={() => navigate('/expenses/add')}
                  className="btn btn-primary"
                >
                  Add your first transaction
                </button>
              }
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;
