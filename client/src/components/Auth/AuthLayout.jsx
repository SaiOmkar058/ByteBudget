import { Link } from 'react-router-dom';
import { FiArrowLeft } from 'react-icons/fi';
import AuthPreview from './AuthPreview';
import PublicThemeToggle from '../Common/PublicThemeToggle';
import '../../styles/Auth.css';

const AuthLayout = ({ children }) => {
  return (
    <div className="auth-layout-container">
      <a href="#auth-main" className="bb-skip-link">
        Skip to main content
      </a>

      <div className="auth-topbar">
        <Link to="/" className="auth-back-link">
          <FiArrowLeft size={16} aria-hidden="true" />
          <span>Back to Home</span>
        </Link>
        <PublicThemeToggle />
      </div>

      <main id="auth-main" className="auth-main" tabIndex={-1}>
        <div className="auth-grid">
          <div className="auth-form-section">
            <div className="auth-form-content">{children}</div>
          </div>
          <aside className="auth-preview-section" aria-label="Product overview preview">
            <AuthPreview />
          </aside>
        </div>
      </main>
    </div>
  );
};

export default AuthLayout;
