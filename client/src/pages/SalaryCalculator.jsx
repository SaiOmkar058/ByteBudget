import { useState } from 'react';
import {
  FiBriefcase,
  FiPercent,
  FiRotateCcw,
  FiCheck,
  FiCheckCircle,
  FiAlertCircle,
  FiInfo,
  FiPlus,
  FiAward,
} from 'react-icons/fi';
import { toast } from 'react-toastify';
import api from '../services/api';
import { PageHeader } from '../components/Common';
import { formatCurrency, getCurrencySymbol } from '../utils/currency';
import { getLocalDateInputValue } from '../utils/date';
import {
  DEFAULT_TAX_YEAR,
  TAX_YEAR_CONFIGS,
  OLD_REGIME,
  compareTaxRegimes,
} from '../utils/taxConfig';
import '../styles/SalaryCalculator.css';

const INR_SYMBOL = getCurrencySymbol('INR');
const fmtInr = (value) => formatCurrency(Math.round(Number(value) || 0), 'INR');

const formatSlabRange = (from, upTo) => {
  if (from === 0) return `Up to ${fmtInr(upTo)}`;
  if (upTo === Infinity) return `Above ${fmtInr(from)}`;
  return `${fmtInr(from + 1)} – ${fmtInr(upTo)}`;
};

const formatRate = (rate) => {
  if (!rate) return '0%';
  return `${Math.round(rate * 100)}%`;
};

const SalaryCalculator = () => {
  const activeConfig = TAX_YEAR_CONFIGS[DEFAULT_TAX_YEAR];
  const [inputs, setInputs] = useState({
    grossAnnualSalary: '',
    section80C: '',
  });
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState(null);
  const [results, setResults] = useState(null);
  const [savingRegimeKey, setSavingRegimeKey] = useState(null);
  const [savedRegimeKey, setSavedRegimeKey] = useState(null);

  const handleChange = (e) => {
    const { name, value } = e.target;
    setInputs((prev) => ({ ...prev, [name]: value }));
    if (error) {
      setError('');
      setErrorField(null);
    }
  };

  const handleCalculate = (e) => {
    e.preventDefault();
    const rawGross = String(inputs.grossAnnualSalary).trim();
    const gross = Number(rawGross);

    if (rawGross === '' || !Number.isFinite(gross) || gross <= 0) {
      const msg = 'Enter a valid annual salary greater than ₹0.';
      setError(msg);
      setErrorField('grossAnnualSalary');
      setResults(null);
      setSavedRegimeKey(null);
      toast.error(msg);
      return;
    }

    const raw80C = String(inputs.section80C).trim();
    const parsed80C = raw80C === '' ? 0 : Number(raw80C);
    if (!Number.isFinite(parsed80C) || parsed80C < 0) {
      const msg = 'Section 80C deduction must be ₹0 or greater.';
      setError(msg);
      setErrorField('section80C');
      setResults(null);
      setSavedRegimeKey(null);
      toast.error(msg);
      return;
    }

    setError('');
    setErrorField(null);
    const comparison = compareTaxRegimes(gross, parsed80C, DEFAULT_TAX_YEAR);
    setResults(comparison);
    setSavedRegimeKey(null);
  };

  const handleReset = () => {
    setInputs({ grossAnnualSalary: '', section80C: '' });
    setError('');
    setErrorField(null);
    setResults(null);
    setSavedRegimeKey(null);
  };

  const handleSaveAsIncome = async (regimeResult) => {
    if (!results || savingRegimeKey || regimeResult.monthlyTakeHome <= 0) return;
    setSavingRegimeKey(regimeResult.regimeKey);
    try {
      const amount = regimeResult.monthlyTakeHome;
      await api.post('/transactions', {
        type: 'income',
        category: 'Salary',
        amount,
        description: `Monthly Take-Home Salary (${regimeResult.label}, ${activeConfig.taxYear})`,
        date: getLocalDateInputValue(),
        budgetCategory: '',
      });
      toast.success(`${fmtInr(amount)} saved as income transaction!`);
      setSavedRegimeKey(regimeResult.regimeKey);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save income');
    } finally {
      setSavingRegimeKey(null);
    }
  };

  const raw80CNum = Number(inputs.section80C);
  const show80CCapHint =
    String(inputs.section80C).trim() !== '' &&
    Number.isFinite(raw80CNum) &&
    raw80CNum > OLD_REGIME.maxSection80C;

  const renderRegimeCard = (regime, isRecommended, isDefault) => {
    const isSaved = savedRegimeKey === regime.regimeKey;
    const isSaving = savingRegimeKey === regime.regimeKey;
    const canSave = regime.monthlyTakeHome > 0 && !savingRegimeKey && !isSaved;

    return (
      <article
        key={regime.regimeKey}
        className={`sc-card sc-regime-card ${isRecommended ? 'is-recommended' : ''}`}
      >
        <div className="sc-regime-head">
          <div>
            <h3 className="sc-regime-title">{regime.label}</h3>
            <p className="sc-regime-sub">{regime.subtitle}</p>
          </div>
          <div className="sc-badge-group">
            {isDefault && <span className="sc-pill is-default">Default</span>}
            {isRecommended && (
              <span className="sc-pill is-recommended">
                <FiAward size={12} aria-hidden="true" />
                <span>Lower Tax</span>
              </span>
            )}
          </div>
        </div>

        <div className="sc-takehome-box">
          <div className="sc-takehome-item">
            <span className="sc-takehome-label">Monthly Take-Home</span>
            <span className="sc-takehome-value is-primary tabular-nums">
              {fmtInr(regime.monthlyTakeHome)}
            </span>
          </div>
          <div className="sc-takehome-item">
            <span className="sc-takehome-label">Annual Take-Home</span>
            <span className="sc-takehome-value tabular-nums">
              {fmtInr(regime.takeHome)}
            </span>
          </div>
        </div>

        <dl className="sc-breakdown">
          <div className="sc-row">
            <dt>Gross Annual Salary</dt>
            <dd className="tabular-nums">{fmtInr(regime.grossSalary)}</dd>
          </div>
          <div className="sc-row">
            <dt>Standard Deduction</dt>
            <dd className="is-deduction tabular-nums">−{fmtInr(regime.standardDeduction)}</dd>
          </div>
          {regime.regimeKey === 'old' && (
            <div className="sc-row">
              <dt>
                Section 80C Deduction
                {regime.section80CWasCapped && (
                  <span className="sc-capped-note"> (capped)</span>
                )}
              </dt>
              <dd className="is-deduction tabular-nums">
                {regime.section80CApplied > 0 ? `−${fmtInr(regime.section80CApplied)}` : fmtInr(0)}
              </dd>
            </div>
          )}
          <div className="sc-row is-emphasis">
            <dt>Net Taxable Income</dt>
            <dd className="tabular-nums">{fmtInr(regime.taxableIncome)}</dd>
          </div>
          <div className="sc-row">
            <dt>Slab Tax</dt>
            <dd className="tabular-nums">{fmtInr(regime.slabTax)}</dd>
          </div>
          {regime.rebateApplied > 0 && (
            <div className="sc-row">
              <dt>Tax Rebate (87A / eq.)</dt>
              <dd className="is-deduction tabular-nums">−{fmtInr(regime.rebateApplied)}</dd>
            </div>
          )}
          {regime.marginalRelief > 0 && (
            <div className="sc-row">
              <dt>Rebate Marginal Relief</dt>
              <dd className="is-deduction tabular-nums">−{fmtInr(regime.marginalRelief)}</dd>
            </div>
          )}
          {regime.rawSurcharge > 0 && (
            <div className="sc-row">
              <dt>Surcharge ({formatRate(regime.surchargeRate)})</dt>
              <dd className="tabular-nums">+{fmtInr(regime.rawSurcharge)}</dd>
            </div>
          )}
          {regime.surchargeMarginalRelief > 0 && (
            <div className="sc-row">
              <dt>Surcharge Marginal Relief</dt>
              <dd className="is-deduction tabular-nums">
                −{fmtInr(regime.surchargeMarginalRelief)}
              </dd>
            </div>
          )}
          <div className="sc-row">
            <dt>Health &amp; Education Cess (4%)</dt>
            <dd className="tabular-nums">+{fmtInr(regime.cessAmount)}</dd>
          </div>
          <div className="sc-row is-total">
            <dt>
              Total Annual Tax
              <span className="sc-effective-rate tabular-nums">
                {' '}({regime.effectiveTaxRate.toFixed(1)}% eff.)
              </span>
            </dt>
            <dd className={`tabular-nums ${regime.totalTax > 0 ? 'is-tax' : 'is-deduction'}`}>
              {fmtInr(regime.totalTax)}
            </dd>
          </div>
        </dl>

        <button
          type="button"
          className={`btn btn-full sc-save-btn ${isSaved ? 'is-saved' : 'btn-outline'} ${isSaving ? 'btn-loading' : ''}`}
          onClick={() => handleSaveAsIncome(regime)}
          disabled={!canSave}
        >
          {isSaved ? (
            <>
              <FiCheck size={16} aria-hidden="true" />
              <span>Saved as Monthly Income</span>
            </>
          ) : (
            <>
              <FiPlus size={16} aria-hidden="true" />
              <span>Save Monthly Take-Home ({fmtInr(regime.monthlyTakeHome)})</span>
            </>
          )}
        </button>
      </article>
    );
  };

  const renderSlabTable = (regime) => (
    <article key={`${regime.regimeKey}-slabs`} className="sc-card">
      <div className="sc-slab-header">
        <h3 className="sc-card-title">{regime.label} — Slab Breakdown</h3>
        <span className="sc-slab-meta tabular-nums">
          Taxable: {fmtInr(regime.taxableIncome)}
        </span>
      </div>
      <div className="sc-table-wrap">
        <table className="sc-slab-table" aria-label={`${regime.label} tax slab breakdown`}>
          <thead>
            <tr>
              <th scope="col">Income Slab</th>
              <th scope="col" className="is-num">Rate</th>
              <th scope="col" className="is-num">Taxable</th>
              <th scope="col" className="is-num">Tax</th>
            </tr>
          </thead>
          <tbody>
            {regime.slabRows.map((row) => (
              <tr key={`${regime.regimeKey}-${row.from}`}>
                <td className="tabular-nums">{formatSlabRange(row.from, row.upTo)}</td>
                <td className="is-num tabular-nums">{formatRate(row.rate)}</td>
                <td className="is-num tabular-nums">{fmtInr(row.taxableInSlab)}</td>
                <td className="is-num tabular-nums">{fmtInr(row.taxForSlab)}</td>
              </tr>
            ))}
            {regime.rebateApplied > 0 && (
              <tr className="sc-summary-row is-deduction">
                <td colSpan={3}>Less: Tax Rebate (up to {fmtInr(regime.rebateLimit)} taxable)</td>
                <td className="is-num tabular-nums">−{fmtInr(regime.rebateApplied)}</td>
              </tr>
            )}
            {regime.marginalRelief > 0 && (
              <tr className="sc-summary-row is-deduction">
                <td colSpan={3}>Less: Rebate Marginal Relief</td>
                <td className="is-num tabular-nums">−{fmtInr(regime.marginalRelief)}</td>
              </tr>
            )}
            {regime.netSurcharge > 0 && (
              <tr className="sc-summary-row">
                <td colSpan={3}>Add: Surcharge (net of relief)</td>
                <td className="is-num tabular-nums">+{fmtInr(regime.netSurcharge)}</td>
              </tr>
            )}
            <tr className="sc-summary-row">
              <td colSpan={3}>Add: Health &amp; Education Cess (4%)</td>
              <td className="is-num tabular-nums">+{fmtInr(regime.cessAmount)}</td>
            </tr>
            <tr className="sc-total-row">
              <td colSpan={3}>Total Tax Liability</td>
              <td className="is-num tabular-nums">{fmtInr(regime.totalTax)}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </article>
  );

  return (
    <div className="sc-page">
      <PageHeader
        title="Take-Home Salary Calculator"
        subtitle="Compare New vs Old Indian income tax regimes for resident salaried individuals (below 60 years)."
        badge={
          <span className="sc-fy-badge">
            <FiPercent size={12} aria-hidden="true" />
            <span>{activeConfig.badge}</span>
          </span>
        }
      />

      {/* Input Card */}
      <section className="sc-card" aria-labelledby="sc-form-heading">
        <div className="sc-card-head">
          <span className="sc-icon-badge" aria-hidden="true">
            <FiBriefcase size={18} />
          </span>
          <div>
            <h3 id="sc-form-heading" className="sc-card-title">
              Salary &amp; Deduction Details
            </h3>
            <p className="sc-card-sub">
              All values are calculated in Indian Rupees (INR).
            </p>
          </div>
        </div>

        <form onSubmit={handleCalculate} className="sc-form" noValidate>
          <div className="sc-form-grid">
            <div className="form-group sc-field">
              <label htmlFor="sc-gross-salary" className="form-label">
                Gross Annual Salary (CTC) *
              </label>
              <div className={`sc-currency-input ${errorField === 'grossAnnualSalary' ? 'is-invalid' : ''}`}>
                <span className="sc-currency-prefix" aria-hidden="true">
                  {INR_SYMBOL}
                </span>
                <input
                  id="sc-gross-salary"
                  type="number"
                  name="grossAnnualSalary"
                  className="sc-currency-field tabular-nums"
                  value={inputs.grossAnnualSalary}
                  onChange={handleChange}
                  placeholder="e.g. 1200000"
                  min="1"
                  step="any"
                  aria-invalid={errorField === 'grossAnnualSalary' || undefined}
                  aria-describedby={errorField === 'grossAnnualSalary' ? 'sc-form-error' : undefined}
                  required
                />
              </div>
              <p className="sc-field-hint">
                Standard deduction auto-applied: ₹75,000 (New) / ₹50,000 (Old).
              </p>
            </div>

            <div className="form-group sc-field">
              <label htmlFor="sc-section-80c" className="form-label">
                Section 80C Deduction <span className="sc-optional">(Old Regime only)</span>
              </label>
              <div className={`sc-currency-input ${errorField === 'section80C' ? 'is-invalid' : ''}`}>
                <span className="sc-currency-prefix" aria-hidden="true">
                  {INR_SYMBOL}
                </span>
                <input
                  id="sc-section-80c"
                  type="number"
                  name="section80C"
                  className="sc-currency-field tabular-nums"
                  value={inputs.section80C}
                  onChange={handleChange}
                  placeholder="e.g. 150000"
                  min="0"
                  step="any"
                  aria-invalid={errorField === 'section80C' || undefined}
                  aria-describedby={errorField === 'section80C' ? 'sc-form-error' : undefined}
                />
              </div>
              <p className={`sc-field-hint ${show80CCapHint ? 'is-warning' : ''}`}>
                {show80CCapHint
                  ? `Capped at ${fmtInr(OLD_REGIME.maxSection80C)} under the Old Tax Regime.`
                  : `EPF, PPF, ELSS, LIC, etc. (maximum ${fmtInr(OLD_REGIME.maxSection80C)}).`}
              </p>
            </div>
          </div>

          {error && (
            <div id="sc-form-error" className="sc-error-banner" role="alert">
              <FiAlertCircle size={16} aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="sc-form-actions">
            <button type="submit" className="btn btn-primary">
              <FiPercent size={15} aria-hidden="true" />
              <span>Calculate Tax</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleReset}
              disabled={!inputs.grossAnnualSalary && !inputs.section80C && !results && !error}
            >
              <FiRotateCcw size={15} aria-hidden="true" />
              <span>Reset</span>
            </button>
          </div>
        </form>
      </section>

      {/* Results Section */}
      {results && (
        <div className="sc-results-stack" aria-live="polite">
          {/* Recommendation Summary Banner */}
          <section
            className={`sc-summary-banner ${results.recommended === 'equal' ? 'is-neutral' : 'is-positive'}`}
            aria-label="Tax regime comparison summary"
          >
            <span className="sc-summary-icon" aria-hidden="true">
              {results.recommended === 'equal' ? (
                <FiInfo size={20} />
              ) : (
                <FiCheckCircle size={20} />
              )}
            </span>
            <div className="sc-summary-body">
              <h3 className="sc-summary-title">
                {results.recommended === 'new'
                  ? `New Tax Regime saves ${fmtInr(results.taxSavings)} per year`
                  : results.recommended === 'old'
                    ? `Old Tax Regime saves ${fmtInr(results.taxSavings)} per year`
                    : 'Both regimes result in identical tax liability'}
              </h3>
              <p className="sc-summary-desc tabular-nums">
                {results.recommended === 'equal'
                  ? `Estimated annual tax is ${fmtInr(results.newRegime.totalTax)} under either regime for ${fmtInr(results.gross)} gross salary.`
                  : `Monthly take-home difference: ${fmtInr(Math.abs(results.newRegime.monthlyTakeHome - results.oldRegime.monthlyTakeHome))} / month (${activeConfig.label}).`}
              </p>
            </div>
          </section>

          {/* 2-Column Regime Comparison */}
          <section className="sc-results-grid" aria-label="Tax regime comparison">
            {renderRegimeCard(
              results.newRegime,
              results.recommended === 'new',
              true
            )}
            {renderRegimeCard(
              results.oldRegime,
              results.recommended === 'old',
              false
            )}
          </section>

          {/* 2-Column Tax Slab Breakdown Tables */}
          <section className="sc-slabs-grid" aria-label="Tax slab breakdown tables">
            {renderSlabTable(results.newRegime)}
            {renderSlabTable(results.oldRegime)}
          </section>
        </div>
      )}

      {/* Assumptions & Disclaimer */}
      <section className="sc-disclaimer" aria-label="Tax calculation assumptions">
        <FiInfo size={16} aria-hidden="true" />
        <p>
          <strong>Estimate only ({activeConfig.label}):</strong> Assumes a resident
          salaried individual below 60 years with salary income only. Includes standard
          deduction, Section 80C (Old Regime, capped at ₹1,50,000), tax rebate (up to
          ₹12,00,000 New / ₹5,00,000 Old), rebate marginal relief (New Regime), surcharge
          with marginal relief, and 4% Health &amp; Education Cess. Special-rate income
          (STCG/LTCG/VDA), HRA, 80D, NPS 80CCD, professional tax, senior/super-senior
          slabs, and statutory ₹10 final rounding are excluded.
        </p>
      </section>
    </div>
  );
};

export default SalaryCalculator;
