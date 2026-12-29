import { Link } from 'react-router-dom';
import {
  FiPieChart,
  FiArrowRight,
  FiArrowDownLeft,
  FiCreditCard,
  FiBarChart2,
  FiTarget,
  FiPercent,
  FiCalendar,
  FiSend,
  FiCheck,
} from 'react-icons/fi';
import { useScrollFadeUp } from '../hooks/useScrollFadeUp';
import { useAuth } from '../hooks/useAuth';
import PublicThemeToggle from '../components/Common/PublicThemeToggle';
import '../styles/Landing.css';

const FEATURES = [
  {
    icon: FiCreditCard,
    title: 'Transaction logging',
    description:
      'Record income, consumption expenses, and investments with clear categories, subcategories, and date filters.',
  },
  {
    icon: FiBarChart2,
    title: 'Reports & insights',
    description:
      'Review monthly trends, category breakdowns, earned vs. other inflows, and savings rates across custom date ranges.',
  },
  {
    icon: FiTarget,
    title: '50/30/20 budgeting',
    description:
      'Track Needs, Wants, and Savings/Investments against monthly income alongside your configured budget targets.',
  },
  {
    icon: FiPercent,
    title: 'Salary calculator',
    description:
      'Estimate take-home pay, deductions, and tax slabs directly inside your workspace without external spreadsheets.',
  },
  {
    icon: FiCalendar,
    title: 'Subscriptions & debts',
    description:
      'Monitor recurring monthly or yearly renewals, track EMI progress, and stay ahead of upcoming due dates.',
  },
  {
    icon: FiSend,
    title: 'Telegram bot sync',
    description:
      'Link your account with a short-lived code to log expenses or check your balance straight from Telegram messages.',
  },
];

const STEPS = [
  {
    step: '01',
    title: 'Create your account',
    description:
      'Sign up with your name, email, and password to open your personal ByteBudget workspace.',
  },
  {
    step: '02',
    title: 'Log income & spending',
    description:
      'Add transactions manually, import CSV records, or capture entries quickly via the Telegram bot.',
  },
  {
    step: '03',
    title: 'Review budgets & trends',
    description:
      'Monitor monthly summaries, reports, recurring bills, and savings targets in one clean dashboard.',
  },
];

const Landing = () => {
  const { user } = useAuth();

  const featuresAnim = useScrollFadeUp();
  const stepsAnim = useScrollFadeUp();
  const ctaAnim = useScrollFadeUp();

  return (
    <div className="lp-page">
      <a href="#lp-main" className="bb-skip-link">
        Skip to main content
      </a>

      {/* Header / Navigation */}
      <header className="lp-header">
        <nav className="lp-nav" aria-label="Primary navigation">
          <Link to="/" className="lp-brand">
            <span className="lp-brand-mark" aria-hidden="true">
              <FiPieChart size={18} />
            </span>
            <span className="lp-brand-text">ByteBudget</span>
          </Link>

          <div className="lp-nav-links">
            <a href="#features" className="lp-nav-link">
              Features
            </a>
            <a href="#how-it-works" className="lp-nav-link">
              How It Works
            </a>
          </div>

          <div className="lp-nav-actions">
            <PublicThemeToggle />
            {user ? (
              <Link to="/dashboard" className="btn btn-primary lp-nav-btn">
                Dashboard
                <FiArrowRight size={16} aria-hidden="true" />
              </Link>
            ) : (
              <>
                <Link to="/login" className="btn btn-outline lp-nav-btn lp-nav-btn-ghost">
                  Sign In
                </Link>
                <Link to="/register" className="btn btn-primary lp-nav-btn">
                  Get Started
                </Link>
              </>
            )}
          </div>
        </nav>
      </header>

      {/* Main Content */}
      <main id="lp-main" className="lp-main" tabIndex={-1}>
        {/* Hero */}
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-hero-copy lp-animate-in">
            <span className="lp-eyebrow">
              <FiPieChart size={14} aria-hidden="true" />
              Personal Finance Tracker
            </span>
            <h1 id="lp-hero-title" className="lp-title">
              Take control of your money{' '}
              <span className="lp-title-accent">with clarity.</span>
            </h1>
            <p className="lp-subtitle">
              Track income, expenses, investments, subscriptions, and debt in one
              focused workspace. Understand where your money goes with clear reports
              and 50/30/20 budgeting.
            </p>
            <div className="lp-hero-actions">
              {user ? (
                <Link to="/dashboard" className="btn btn-primary lp-cta-btn">
                  Go to Dashboard
                  <FiArrowRight size={17} aria-hidden="true" />
                </Link>
              ) : (
                <>
                  <Link to="/register" className="btn btn-primary lp-cta-btn">
                    Get Started
                    <FiArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <Link to="/login" className="btn btn-outline lp-cta-btn">
                    Sign In
                  </Link>
                </>
              )}
            </div>
            <ul className="lp-trust-list" aria-label="Workspace highlights">
              <li className="lp-trust-item">
                <FiCheck size={15} className="lp-trust-icon" aria-hidden="true" />
                Light &amp; dark themes
              </li>
              <li className="lp-trust-item">
                <FiCheck size={15} className="lp-trust-icon" aria-hidden="true" />
                Multi-currency formatting
              </li>
              <li className="lp-trust-item">
                <FiCheck size={15} className="lp-trust-icon" aria-hidden="true" />
                Desktop &amp; mobile ready
              </li>
            </ul>
          </div>

          <div className="lp-hero-visual lp-animate-in lp-delay-2">
            <div
              className="lp-preview-card"
              role="region"
              aria-label="Illustrative monthly overview sample"
            >
              <div className="lp-preview-head">
                <div>
                  <p className="lp-preview-title">Monthly Overview</p>
                  <p className="lp-preview-caption">Illustrative sample data</p>
                </div>
                <span className="lp-sample-badge">Sample</span>
              </div>

              <div className="lp-preview-stats">
                <div className="lp-preview-stat">
                  <p className="lp-preview-stat-label">Income</p>
                  <p className="lp-preview-stat-val is-income tabular-nums">₹45,000</p>
                </div>
                <div className="lp-preview-stat">
                  <p className="lp-preview-stat-label">Expenses</p>
                  <p className="lp-preview-stat-val is-expense tabular-nums">₹32,450</p>
                </div>
                <div className="lp-preview-stat">
                  <p className="lp-preview-stat-label">Balance</p>
                  <p className="lp-preview-stat-val is-balance tabular-nums">₹12,550</p>
                </div>
              </div>

              <div className="lp-preview-bars" role="group" aria-label="Sample spending breakdown">
                <div className="lp-bar-row">
                  <span className="lp-bar-label">Food</span>
                  <div className="lp-bar-track" aria-hidden="true">
                    <div className="lp-bar-fill is-food" />
                  </div>
                  <span className="lp-bar-amount tabular-nums">₹8,500</span>
                </div>
                <div className="lp-bar-row">
                  <span className="lp-bar-label">Bills</span>
                  <div className="lp-bar-track" aria-hidden="true">
                    <div className="lp-bar-fill is-bills" />
                  </div>
                  <span className="lp-bar-amount tabular-nums">₹4,800</span>
                </div>
                <div className="lp-bar-row">
                  <span className="lp-bar-label">Transport</span>
                  <div className="lp-bar-track" aria-hidden="true">
                    <div className="lp-bar-fill is-transport" />
                  </div>
                  <span className="lp-bar-amount tabular-nums">₹3,200</span>
                </div>
              </div>

              <div className="lp-preview-divider" />

              <div className="lp-preview-recent">
                <div className="lp-preview-recent-left">
                  <span className="lp-preview-tx-icon" aria-hidden="true">
                    <FiArrowDownLeft size={16} />
                  </span>
                  <div>
                    <p className="lp-preview-tx-name">Monthly Salary</p>
                    <p className="lp-preview-tx-meta">Income · Sample entry</p>
                  </div>
                </div>
                <span className="lp-preview-tx-amt tabular-nums">+₹45,000</span>
              </div>

              <p className="lp-sample-disclaimer">
                All figures shown above are illustrative sample data.
              </p>
            </div>
          </div>
        </section>

        {/* Features */}
        <section
          id="features"
          className={`lp-section scroll-fade-up ${featuresAnim.isVisible ? 'is-visible' : ''}`}
          ref={featuresAnim.ref}
          aria-labelledby="lp-features-heading"
        >
          <div className="lp-section-header">
            <p className="lp-section-eyebrow">Features</p>
            <h2 id="lp-features-heading">Everything you need to track your finances</h2>
            <p>
              Built around the tools you actually use each month—from daily expense
              logging to recurring bills and tax planning.
            </p>
          </div>
          <div className="lp-features-grid">
            {FEATURES.map((feature) => {
              const FeatureIcon = feature.icon;
              return (
                <article key={feature.title} className="lp-feature-card">
                  <span className="lp-feature-icon" aria-hidden="true">
                    <FeatureIcon size={21} />
                  </span>
                  <h3>{feature.title}</h3>
                  <p>{feature.description}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          className={`lp-section scroll-fade-up ${stepsAnim.isVisible ? 'is-visible' : ''}`}
          ref={stepsAnim.ref}
          aria-labelledby="lp-steps-heading"
        >
          <div className="lp-section-header">
            <p className="lp-section-eyebrow">How It Works</p>
            <h2 id="lp-steps-heading">Get organized in three simple steps</h2>
            <p>Set up your workspace and start tracking in minutes.</p>
          </div>
          <div className="lp-steps-grid">
            {STEPS.map(({ step, title, description }) => (
              <article key={step} className="lp-step-card">
                <span className="lp-step-badge" aria-hidden="true">
                  {step}
                </span>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </section>

        {/* CTA Banner */}
        <section
          className={`lp-cta-section scroll-fade-up ${ctaAnim.isVisible ? 'is-visible' : ''}`}
          ref={ctaAnim.ref}
          aria-labelledby="lp-cta-heading"
        >
          <div className="lp-cta-card">
            <h2 id="lp-cta-heading">Ready to bring clarity to your budget?</h2>
            <p>
              Open your ByteBudget workspace to log transactions, track monthly
              targets, and monitor your savings rate.
            </p>
            <div className="lp-cta-actions">
              {user ? (
                <Link to="/dashboard" className="btn lp-cta-primary">
                  Go to Dashboard
                  <FiArrowRight size={17} aria-hidden="true" />
                </Link>
              ) : (
                <>
                  <Link to="/register" className="btn lp-cta-primary">
                    Get Started
                    <FiArrowRight size={17} aria-hidden="true" />
                  </Link>
                  <Link to="/login" className="btn lp-cta-secondary">
                    Sign In
                  </Link>
                </>
              )}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <p className="lp-footer-copy">
            © {new Date().getFullYear()} ByteBudget
          </p>
          <nav className="lp-footer-links" aria-label="Footer navigation">
            <a href="#features" className="lp-footer-link">
              Features
            </a>
            <a href="#how-it-works" className="lp-footer-link">
              How It Works
            </a>
            <Link to="/login" className="lp-footer-link">
              Sign In
            </Link>
            <Link to="/register" className="lp-footer-link">
              Get Started
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
};

export default Landing;
