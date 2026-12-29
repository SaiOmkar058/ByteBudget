import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bar } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend,
} from 'chart.js';
import {
  FiTrendingUp,
  FiTrendingDown,
  FiShoppingBag,
  FiLayers,
  FiActivity,
  FiAlertTriangle,
  FiAlertCircle,
  FiCheckCircle,
  FiMinusCircle,
  FiTarget,
  FiPieChart,
  FiRefreshCw,
  FiBriefcase,
  FiBarChart2,
  FiCalendar,
  FiCompass,
  FiDollarSign,
} from 'react-icons/fi';
import { toast } from 'react-toastify';
import api from '../services/api';
import { useAuth } from '../hooks/useAuth';
import {
  PageHeader,
  CustomSelect,
  DatePicker,
  LoadingState,
  EmptyState,
} from '../components/Common';
import { formatCurrency } from '../utils/currency';
import { getCategoryColor } from '../utils/categories';
import {
  REPORT_PERIODS,
  getDefaultCustomRange,
  buildReportData,
  formatPercent,
} from '../utils/reports';
import '../styles/Reports.css';

ChartJS.register(
  BarController,
  BarElement,
  CategoryScale,
  LinearScale,
  Tooltip,
  Legend
);

const getActiveTheme = () => {
  if (typeof document === 'undefined') return 'light';
  return (
    document.documentElement.getAttribute('data-theme') ||
    document.body.getAttribute('data-theme') ||
    'light'
  );
};

const INSIGHT_ICONS = {
  alert: FiAlertTriangle,
  trendingUp: FiTrendingUp,
  trendingDown: FiTrendingDown,
  check: FiCheckCircle,
  minus: FiMinusCircle,
  target: FiTarget,
  investment: FiLayers,
  layers: FiLayers,
  refresh: FiRefreshCw,
  wallet: FiBriefcase,
  pie: FiPieChart,
  activity: FiActivity,
};

const CATEGORY_TABS = [
  { id: 'consumption', label: 'Consumption' },
  { id: 'all', label: 'All Outflows' },
  { id: 'investments', label: 'Investments' },
];

const Reports = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const currency = user?.preferences?.currency || localStorage.getItem('currency') || 'INR';
  const categoryTabRefs = useRef([]);

  const [transactions, setTransactions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [period, setPeriod] = useState('last-6-months');
  const [customStart, setCustomStart] = useState(() => getDefaultCustomRange().start);
  const [customEnd, setCustomEnd] = useState(() => getDefaultCustomRange().end);
  const [categoryView, setCategoryView] = useState('consumption');

  const handleCategoryTabKeyDown = (event, index) => {
    let nextIndex = null;
    if (event.key === 'ArrowRight') {
      nextIndex = (index + 1) % CATEGORY_TABS.length;
    } else if (event.key === 'ArrowLeft') {
      nextIndex = (index - 1 + CATEGORY_TABS.length) % CATEGORY_TABS.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = CATEGORY_TABS.length - 1;
    }

    if (nextIndex === null) return;
    event.preventDefault();
    setCategoryView(CATEGORY_TABS[nextIndex].id);
    categoryTabRefs.current[nextIndex]?.focus();
  };

  const [theme, setTheme] = useState(getActiveTheme);

  useEffect(() => {
    const syncTheme = () => setTheme(getActiveTheme());
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const fetchTransactions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const txRes = await api.get('/transactions');
      setTransactions(Array.isArray(txRes.data) ? txRes.data : []);
    } catch (err) {
      const msg = err.response?.data?.message || 'Failed to load report data.';
      setError(msg);
      toast.error(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  const report = useMemo(
    () =>
      buildReportData(transactions, period, {
        customStart,
        customEnd,
        currency,
      }),
    [transactions, period, customStart, customEnd, currency]
  );

  const { range, totalTransactionCount, stats, chart, categories, mom, insights } = report;

  const isDark = theme === 'dark';

  const chartData = useMemo(
    () => ({
      labels: chart.labels,
      datasets: [
        {
          label: 'Income',
          data: chart.income,
          backgroundColor: isDark ? 'rgba(16, 185, 129, 0.85)' : 'rgba(5, 150, 105, 0.85)',
          hoverBackgroundColor: isDark ? '#10b981' : '#047857',
          borderRadius: 5,
          maxBarThickness: 28,
        },
        {
          label: 'Consumption Expenses',
          data: chart.consumption,
          backgroundColor: isDark ? 'rgba(248, 113, 113, 0.85)' : 'rgba(220, 38, 38, 0.82)',
          hoverBackgroundColor: isDark ? '#f87171' : '#b91c1c',
          borderRadius: 5,
          maxBarThickness: 28,
        },
        {
          label: 'Investments',
          data: chart.investments,
          backgroundColor: isDark ? 'rgba(129, 140, 248, 0.88)' : 'rgba(79, 70, 229, 0.85)',
          hoverBackgroundColor: isDark ? '#818cf8' : '#4338ca',
          borderRadius: 5,
          maxBarThickness: 28,
        },
      ],
    }),
    [chart, isDark]
  );

  const chartOptions = useMemo(() => {
    const legendColor = isDark ? '#cbd5e1' : '#334155';
    const tickColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.06)';
    const tooltipBg = isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.98)';
    const tooltipTitle = isDark ? '#f8fafc' : '#0f172a';
    const tooltipBody = isDark ? '#cbd5e1' : '#475569';
    const tooltipBorder = isDark ? '#334155' : '#e2e8f0';

    return {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: {
          position: 'top',
          align: 'start',
          labels: {
            color: legendColor,
            usePointStyle: true,
            pointStyle: 'rectRounded',
            boxWidth: 10,
            boxHeight: 10,
            padding: 16,
            font: { size: 12, weight: '500' },
          },
        },
        tooltip: {
          mode: 'index',
          intersect: false,
          backgroundColor: tooltipBg,
          titleColor: tooltipTitle,
          bodyColor: tooltipBody,
          borderColor: tooltipBorder,
          borderWidth: 1,
          cornerRadius: 8,
          padding: 12,
          callbacks: {
            label: (context) =>
              `${context.dataset.label}: ${formatCurrency(context.parsed.y, currency)}`,
          },
        },
      },
      scales: {
        y: {
          beginAtZero: true,
          border: { display: false },
          grid: { color: gridColor },
          ticks: {
            color: tickColor,
            font: { size: 11 },
            callback: (value) => formatCurrency(value, currency),
          },
        },
        x: {
          grid: { display: false },
          ticks: {
            color: tickColor,
            font: { size: 11 },
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 12,
          },
        },
      },
      interaction: { mode: 'index', intersect: false },
      animation: { duration: 450 },
    };
  }, [isDark, currency]);

  const activeCategoryRows = categories[categoryView] || [];
  const activeCategoryTotal =
    categoryView === 'consumption'
      ? stats.consumptionExpenses
      : categoryView === 'investments'
        ? stats.investments
        : stats.totalOutflows;

  const incomeCompositionRows = [
    {
      id: 'earned',
      label: 'Earned Income',
      hint: 'Salary, Freelance, Business, Bonus',
      amount: stats.incomeBreakdown.earned,
      color: 'var(--income-color)',
      icon: FiBriefcase,
      toneClass: 'is-income',
    },
    {
      id: 'investmentPassive',
      label: 'Investment & Passive',
      hint: 'Returns, Interest, Dividends, Rent',
      amount: stats.incomeBreakdown.investmentPassive,
      color: 'var(--investment-color)',
      icon: FiLayers,
      toneClass: 'is-investment',
    },
    {
      id: 'refunds',
      label: 'Refunds & Reimbursements',
      hint: 'Cashbacks, Refunds, Reimbursements',
      amount: stats.incomeBreakdown.refunds,
      color: '#0ea5e9',
      icon: FiRefreshCw,
      toneClass: 'is-info',
    },
    {
      id: 'other',
      label: 'Other Inflows',
      hint: 'Gifts, Allowances, Other',
      amount: stats.incomeBreakdown.other,
      color: '#64748b',
      icon: FiDollarSign,
      toneClass: 'is-neutral',
    },
  ];

  const getSavingsTone = () => {
    if (stats.savingsRate === null) return 'is-neutral';
    if (stats.savingsRate < 0) return 'is-danger';
    if (stats.savingsRate === 0) return 'is-warning';
    return 'is-positive';
  };

  const getSavingsSublabel = () => {
    if (stats.totalIncome === 0) return 'No income recorded in period';
    if (stats.savingsRate < 0) return 'Consumption exceeded income';
    if (stats.savingsRate === 0) return 'Break-even on consumption';
    return `${formatCurrency(stats.savingsAndInvestmentAmount, currency)} retained + invested`;
  };

  const getBalanceTone = () => {
    if (stats.netBalance > 0) return 'is-income';
    if (stats.netBalance < 0) return 'is-expense';
    return 'is-neutral';
  };

  return (
    <div className="rpt-page">
      <PageHeader
        title="Reports & Insights"
        subtitle="Track income sources, consumption spending, investments, and trends."
        badge={
          range.isValid && range.label ? (
            <span className="rpt-range-badge">
              <FiCalendar size={13} aria-hidden="true" />
              <span>{range.label}</span>
            </span>
          ) : null
        }
        actions={
          <CustomSelect
            value={period}
            onChange={(val) => setPeriod(val)}
            options={REPORT_PERIODS}
            labelPrefix="Period"
            ariaLabel="Select report period"
            align="right"
          />
        }
      />

      {/* Custom Date Range Controls */}
      {period === 'custom' && (
        <section className="rpt-custom-bar" aria-label="Custom date range">
          <div className="rpt-custom-field">
            <label htmlFor="rpt-custom-start" className="form-label">
              Start Date
            </label>
            <DatePicker
              id="rpt-custom-start"
              value={customStart}
              onChange={setCustomStart}
              max={customEnd || undefined}
              currency={currency}
              size="sm"
              invalid={Boolean(range.error && !customStart)}
              ariaLabel="Report start date"
            />
          </div>
          <div className="rpt-custom-field">
            <label htmlFor="rpt-custom-end" className="form-label">
              End Date
            </label>
            <DatePicker
              id="rpt-custom-end"
              value={customEnd}
              onChange={setCustomEnd}
              min={customStart || undefined}
              currency={currency}
              size="sm"
              align="right"
              invalid={Boolean(range.error && !customEnd)}
              ariaLabel="Report end date"
            />
          </div>
          {range.error && (
            <p className="rpt-custom-error" role="alert">
              <FiAlertCircle size={15} aria-hidden="true" />
              <span>{range.error}</span>
            </p>
          )}
        </section>
      )}

      {/* States: Loading / Error / Empty */}
      {loading ? (
        <div className="rpt-card">
          <LoadingState message="Loading financial reports..." />
        </div>
      ) : error ? (
        <div className="rpt-error-banner" role="alert">
          <div className="rpt-error-content">
            <FiAlertCircle size={20} aria-hidden="true" />
            <div>
              <h3 className="rpt-error-title">Unable to load reports</h3>
              <p className="rpt-error-text">{error}</p>
            </div>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={fetchTransactions}>
            <FiRefreshCw size={14} aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      ) : totalTransactionCount === 0 ? (
        <EmptyState
          icon={<FiBarChart2 size={24} aria-hidden="true" />}
          title="No transactions yet"
          description="Add income, expenses, or investments to unlock cash flow charts, category breakdowns, and financial insights."
          action={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => navigate('/transactions')}
            >
              Go to Transactions
            </button>
          }
        />
      ) : !range.isValid ? (
        <EmptyState
          icon={<FiCalendar size={24} aria-hidden="true" />}
          title="Choose a valid date range"
          description={range.error || 'Select a start and end date to generate your report.'}
        />
      ) : stats.transactionCount === 0 ? (
        <EmptyState
          icon={<FiCalendar size={24} aria-hidden="true" />}
          title="No data for this period"
          description={`No transactions were recorded during ${range.label}. Try selecting a wider period or custom range.`}
          action={
            <div className="rpt-empty-actions">
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => setPeriod('all-time')}
              >
                Show All Time
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPeriod('last-6-months')}
              >
                Reset to Last 6 Months
              </button>
            </div>
          }
        />
      ) : (
        <>
          {/* Primary KPI Summary Cards */}
          <section className="rpt-kpi-grid" aria-label="Financial summary">
            <article className="rpt-kpi-card">
              <div className="rpt-kpi-icon is-income" aria-hidden="true">
                <FiTrendingUp size={20} />
              </div>
              <div className="rpt-kpi-body">
                <p className="rpt-kpi-label">Total Income</p>
                <p className="rpt-kpi-value tabular-nums">
                  {formatCurrency(stats.totalIncome, currency)}
                </p>
                <p className="rpt-kpi-meta tabular-nums">
                  Earned: {formatCurrency(stats.incomeBreakdown.earned, currency)}
                </p>
              </div>
            </article>

            <article className="rpt-kpi-card">
              <div className="rpt-kpi-icon is-expense" aria-hidden="true">
                <FiShoppingBag size={20} />
              </div>
              <div className="rpt-kpi-body">
                <p className="rpt-kpi-label">Consumption Expenses</p>
                <p className="rpt-kpi-value tabular-nums">
                  {formatCurrency(stats.consumptionExpenses, currency)}
                </p>
                <p className="rpt-kpi-meta">Excludes investments</p>
              </div>
            </article>

            <article className="rpt-kpi-card">
              <div className="rpt-kpi-icon is-investment" aria-hidden="true">
                <FiLayers size={20} />
              </div>
              <div className="rpt-kpi-body">
                <p className="rpt-kpi-label">Investments</p>
                <p className="rpt-kpi-value tabular-nums">
                  {formatCurrency(stats.investments, currency)}
                </p>
                <p className="rpt-kpi-meta">Wealth-building outflows</p>
              </div>
            </article>

            <article className="rpt-kpi-card">
              <div className={`rpt-kpi-icon ${getBalanceTone()}`} aria-hidden="true">
                <FiActivity size={20} />
              </div>
              <div className="rpt-kpi-body">
                <p className="rpt-kpi-label">Net Balance</p>
                <p className={`rpt-kpi-value tabular-nums ${getBalanceTone()}`}>
                  {formatCurrency(stats.netBalance, currency)}
                </p>
                <p className="rpt-kpi-meta">Income − Consumption − Inv.</p>
              </div>
            </article>
          </section>

          {/* Financial Ratios Strip */}
          <section className="rpt-ratios-grid" aria-label="Income allocation ratios">
            <div className={`rpt-ratio-card ${getSavingsTone()}`}>
              <div className="rpt-ratio-top">
                <span className="rpt-ratio-label">Savings &amp; Investment Rate</span>
                <span className="rpt-ratio-value tabular-nums">
                  {formatPercent(stats.savingsRate)}
                </span>
              </div>
              <p className="rpt-ratio-hint">{getSavingsSublabel()}</p>
            </div>

            <div className="rpt-ratio-card is-neutral">
              <div className="rpt-ratio-top">
                <span className="rpt-ratio-label">Consumption Rate</span>
                <span className="rpt-ratio-value tabular-nums">
                  {formatPercent(stats.consumptionRate)}
                </span>
              </div>
              <p className="rpt-ratio-hint">
                {stats.totalIncome === 0
                  ? 'Requires positive income'
                  : 'Consumption Expenses ÷ Total Income'}
              </p>
            </div>

            <div className="rpt-ratio-card is-neutral">
              <div className="rpt-ratio-top">
                <span className="rpt-ratio-label">Investment Rate</span>
                <span className="rpt-ratio-value tabular-nums">
                  {formatPercent(stats.investmentRate)}
                </span>
              </div>
              <p className="rpt-ratio-hint">
                {stats.totalIncome === 0
                  ? 'Requires positive income'
                  : 'Investments ÷ Total Income'}
              </p>
            </div>
          </section>

          {/* Cash Flow Chart (Chart.js) */}
          <section className="rpt-card">
            <div className="rpt-card-header">
              <div>
                <h3 className="rpt-card-title">
                  {chart.granularity === 'daily'
                    ? 'Daily Income, Consumption & Investments'
                    : 'Monthly Income, Consumption & Investments'}
                </h3>
                <p className="rpt-card-subtitle">
                  {chart.granularity === 'daily'
                    ? `Day-by-day activity across ${range.label}.`
                    : 'Missing calendar months are filled with zero values for accurate trend visibility.'}
                </p>
              </div>
            </div>
            <div className="rpt-chart-wrap">
              <Bar data={chartData} options={chartOptions} />
            </div>
          </section>

          {/* Category Breakdown + Income Composition */}
          <section className="rpt-split-grid">
            {/* Category Breakdown */}
            <article className="rpt-card">
              <div className="rpt-card-header rpt-card-header-wrap">
                <div>
                  <h3 className="rpt-card-title">Category Breakdown</h3>
                  <p className="rpt-card-subtitle">
                    {categoryView === 'consumption'
                      ? `Consumption spending: ${formatCurrency(activeCategoryTotal, currency)}`
                      : categoryView === 'investments'
                        ? `Investments allocated: ${formatCurrency(activeCategoryTotal, currency)}`
                        : `All outflows combined: ${formatCurrency(activeCategoryTotal, currency)}`}
                  </p>
                </div>

                <div
                  className="rpt-segmented"
                  role="tablist"
                  aria-label="Category breakdown view"
                >
                  {CATEGORY_TABS.map((tab, index) => {
                    const isActive = categoryView === tab.id;
                    return (
                      <button
                        key={tab.id}
                        ref={(el) => {
                          categoryTabRefs.current[index] = el;
                        }}
                        type="button"
                        role="tab"
                        id={`rpt-cat-tab-${tab.id}`}
                        tabIndex={isActive ? 0 : -1}
                        aria-selected={isActive}
                        aria-controls="rpt-cat-panel"
                        className={`rpt-segmented-btn ${isActive ? 'is-active' : ''}`}
                        onClick={() => setCategoryView(tab.id)}
                        onKeyDown={(e) => handleCategoryTabKeyDown(e, index)}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div
                id="rpt-cat-panel"
                role="tabpanel"
                aria-labelledby={`rpt-cat-tab-${categoryView}`}
              >
              {activeCategoryRows.length === 0 ? (
                <EmptyState
                  icon={<FiPieChart size={22} aria-hidden="true" />}
                  title={
                    categoryView === 'investments'
                      ? 'No investments in this period'
                      : categoryView === 'consumption'
                        ? 'No consumption expenses in this period'
                        : 'No outflows in this period'
                  }
                  description="Try switching views or selecting a wider date range."
                />
              ) : (
                <div className="rpt-category-list">
                  {activeCategoryRows.map((item) => (
                    <div key={item.category} className="rpt-category-row">
                      <div className="rpt-category-info">
                        <div className="rpt-category-meta">
                          <span className="rpt-category-name">
                            {item.category}
                            {categoryView === 'all' && item.isInvestment && (
                              <span className="rpt-inv-pill">Investment</span>
                            )}
                          </span>
                          <span className="rpt-category-amount tabular-nums">
                            {formatCurrency(item.amount, currency)}
                          </span>
                        </div>
                        <div className="rpt-progress-track">
                          <div
                            className="rpt-progress-fill"
                            style={{
                              width: `${Math.min(Math.max(item.percentage, 0), 100)}%`,
                              backgroundColor:
                                categoryView === 'investments'
                                  ? 'var(--investment-color)'
                                  : getCategoryColor(item.category, 'expense'),
                            }}
                          />
                        </div>
                      </div>
                      <span className="rpt-category-pct tabular-nums">
                        {formatPercent(item.percentage, 1)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              </div>
            </article>

            {/* Income Composition */}
            <article className="rpt-card">
              <div className="rpt-card-header">
                <div>
                  <h3 className="rpt-card-title">Income Composition</h3>
                  <p className="rpt-card-subtitle">
                    {stats.totalIncome > 0
                      ? `Total inflows: ${formatCurrency(stats.totalIncome, currency)}`
                      : 'No income recorded during this period.'}
                  </p>
                </div>
              </div>

              {stats.totalIncome === 0 ? (
                <EmptyState
                  icon={<FiDollarSign size={22} aria-hidden="true" />}
                  title="No income inflows"
                  description="Percentage shares are hidden while total income is zero."
                />
              ) : (
                <div className="rpt-income-list">
                  {incomeCompositionRows.map((row) => {
                    const Icon = row.icon;
                    const pct = stats.totalIncome > 0 ? (row.amount / stats.totalIncome) * 100 : 0;
                    return (
                      <div key={row.id} className="rpt-income-row">
                        <div className={`rpt-income-icon ${row.toneClass}`} aria-hidden="true">
                          <Icon size={16} />
                        </div>
                        <div className="rpt-income-body">
                          <div className="rpt-category-meta">
                            <span className="rpt-category-name">{row.label}</span>
                            <span className="rpt-category-amount tabular-nums">
                              {formatCurrency(row.amount, currency)}
                            </span>
                          </div>
                          <div className="rpt-progress-track">
                            <div
                              className="rpt-progress-fill"
                              style={{
                                width: `${Math.min(Math.max(pct, 0), 100)}%`,
                                backgroundColor: row.color,
                              }}
                            />
                          </div>
                          <div className="rpt-income-foot">
                            <span className="rpt-income-hint">{row.hint}</span>
                            <span className="rpt-income-pct tabular-nums">
                              {formatPercent(pct, 1)}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </article>
          </section>

          {/* Financial Insights Card Grid */}
          <section className="rpt-card" aria-label="Financial insights">
            <div className="rpt-card-header">
              <div className="rpt-insights-heading">
                <span className="rpt-insights-badge" aria-hidden="true">
                  <FiCompass size={18} />
                </span>
                <div>
                  <h3 className="rpt-card-title">Financial Insights</h3>
                  <p className="rpt-card-subtitle">
                    {mom
                      ? `Includes consecutive month comparison: ${mom.currentLabel} vs ${mom.previousLabel}.`
                      : 'Month-over-month comparisons appear when at least two calendar months are in range.'}
                  </p>
                </div>
              </div>
            </div>

            {insights.length === 0 ? (
              <EmptyState
                icon={<FiCompass size={22} aria-hidden="true" />}
                title="No insights available yet"
                description="Add more income or spending activity in this period to generate insights."
              />
            ) : (
              <div className="rpt-insights-grid">
                {insights.map((insight) => {
                  const Icon = INSIGHT_ICONS[insight.iconKey] || FiActivity;
                  return (
                    <article
                      key={insight.id}
                      className={`rpt-insight-item is-${insight.tone}`}
                    >
                      <div className={`rpt-insight-icon is-${insight.tone}`} aria-hidden="true">
                        <Icon size={18} />
                      </div>
                      <div className="rpt-insight-content">
                        <h4 className="rpt-insight-title">{insight.title}</h4>
                        <p className="rpt-insight-desc">{insight.description}</p>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
};

export default Reports;
