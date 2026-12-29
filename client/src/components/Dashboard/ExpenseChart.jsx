import React, { useEffect, useState } from 'react';
import { Line } from 'react-chartjs-2';
import { CustomSelect } from '../Common';
import { formatCurrency } from '../../utils/currency';
import {
  Chart as ChartJS,
  LineController,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';

ChartJS.register(
  LineController,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

const getActiveTheme = () => {
  if (typeof document === 'undefined') return 'light';
  return (
    document.documentElement.getAttribute('data-theme') ||
    document.body.getAttribute('data-theme') ||
    'light'
  );
};

const PERIOD_OPTIONS = [
  { value: 'this-month', label: 'This Month' },
  { value: 'last-6-months', label: 'Last 6 Months' },
  { value: 'this-year', label: 'This Year' },
  { value: 'last-year', label: 'Last Year' },
  { value: 'all-time', label: 'All Time' },
];

export const ExpenseChart = ({ data, selectedPeriod, onPeriodChange, currency = 'INR' }) => {
  const [theme, setTheme] = useState(getActiveTheme);

  useEffect(() => {
    const syncTheme = () => setTheme(getActiveTheme());
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    observer.observe(document.body, { attributes: true, attributeFilter: ['data-theme'] });
    return () => observer.disconnect();
  }, []);

  const isDark = theme === 'dark';
  const pointBorderColor = isDark ? '#111827' : '#ffffff';
  const legendColor = isDark ? '#cbd5e1' : '#334155';
  const tickColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? 'rgba(148, 163, 184, 0.14)' : 'rgba(15, 23, 42, 0.06)';
  const tooltipBg = isDark ? 'rgba(15, 23, 42, 0.96)' : 'rgba(255, 255, 255, 0.96)';
  const tooltipTitle = isDark ? '#f8fafc' : '#0f172a';
  const tooltipBody = isDark ? '#cbd5e1' : '#475569';
  const tooltipBorder = isDark ? '#334155' : '#e2e8f0';

  const chartData = {
    labels: data?.labels || [],
    datasets: [
      {
        label: 'Income',
        data: data?.income || [],
        borderColor: '#10B981',
        backgroundColor: isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.1)',
        tension: 0.3,
        fill: true,
        pointBackgroundColor: '#10B981',
        pointBorderColor,
        pointBorderWidth: 2,
        pointRadius: 4,
        pointHoverRadius: 6,
      },
      {
        label: 'Expenses',
        data: data?.expenses || [],
        borderColor: '#EF4444',
        backgroundColor: isDark ? 'rgba(239, 68, 68, 0.16)' : 'rgba(239, 68, 68, 0.1)',
        tension: 0.3,
        fill: true,
        pointBackgroundColor: '#EF4444',
        pointBorderColor,
        pointBorderWidth: 2,
        pointRadius: 4,
        pointHoverRadius: 6,
      },
    ],
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: {
        position: 'top',
        labels: {
          color: legendColor,
          usePointStyle: true,
          padding: 20,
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
          label: function (context) {
            return `${context.dataset.label}: ${formatCurrency(context.parsed.y, currency)}`;
          },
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
          callback: function (value) {
            return formatCurrency(value, currency);
          },
          font: { size: 11 },
        },
      },
      x: {
        grid: { display: false },
        ticks: {
          color: tickColor,
          font: { size: 11 },
        },
      },
    },
    interaction: { mode: 'nearest', axis: 'x', intersect: false },
    animation: { duration: 1000, easing: 'easeInOutQuart' },
  };

  return (
    <div className="chart-container">
      <div className="chart-header">
        <h3 className="chart-title">Expense Overview</h3>
        <CustomSelect
          value={selectedPeriod}
          onChange={onPeriodChange}
          options={PERIOD_OPTIONS}
          ariaLabel="Select chart period"
          size="sm"
          align="right"
        />
      </div>
      <div className="chart-wrapper">
        <Line data={chartData} options={options} />
      </div>
    </div>
  );
};

export default ExpenseChart;
