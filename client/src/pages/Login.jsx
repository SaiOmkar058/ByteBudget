import { useState, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { FiPieChart, FiEye, FiEyeOff, FiAlertTriangle } from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth';
import AuthLayout from '../components/Auth/AuthLayout';
import '../styles/Auth.css';

const Login = () => {
  const [formData, setFormData] = useState({
    email: '',
    password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { login } = useAuth();
  const navigate = useNavigate();
  const submittingRef = useRef(false);

  const handleChange = (e) => {
    if (error) setError('');
    setFormData({
      ...formData,
      [e.target.name]: e.target.value,
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (loading || submittingRef.current) {
      return;
    }

    // Basic validation
    if (!formData.email || !formData.password) {
      setError('Please fill in all fields');
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setError('');

    try {
      await login(formData.email, formData.password);
      // Success: Immediate redirect without toast
      navigate('/dashboard');
    } catch (err) {
      setError(err.response?.data?.message || 'Login failed. Please check your credentials.');
      submittingRef.current = false;
      setLoading(false);
    }
  };

  return (
    <AuthLayout>
      <div className="auth-header">
        <div className="auth-brand">
          <span className="auth-brand-mark" aria-hidden="true">
            <FiPieChart size={18} />
          </span>
          <span className="auth-brand-name">ByteBudget</span>
        </div>
        <h1 className="auth-title">Welcome back</h1>
        <p className="auth-subtitle">Sign in to continue to your dashboard.</p>
      </div>

      {error && (
        <div className="auth-alert error" role="alert" aria-live="assertive">
          <span className="alert-icon" aria-hidden="true">
            <FiAlertTriangle size={16} />
          </span>
          <span>{error}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="auth-form"
        autoComplete="on"
      >
        <div className="form-group">
          <label htmlFor="email" className="form-label">
            Email Address
          </label>
          <input
            type="email"
            id="email"
            name="email"
            className="form-input"
            value={formData.email}
            onChange={handleChange}
            required
            placeholder="name@company.com"
            autoComplete="email"
          />
        </div>

        <div className="form-group">
          <label htmlFor="password" className="form-label">
            Password
          </label>
          <div className="auth-password-wrap">
            <input
              type={showPassword ? 'text' : 'password'}
              id="password"
              name="password"
              className="form-input"
              value={formData.password}
              onChange={handleChange}
              required
              placeholder="Enter your password"
              autoComplete="current-password"
            />
            <button
              type="button"
              className="auth-password-toggle"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <FiEyeOff size={18} aria-hidden="true" /> : <FiEye size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <button
          id="submit-login"
          name="submit-login"
          type="submit"
          className="btn btn-primary btn-block auth-submit-btn"
          disabled={loading}
          aria-busy={loading}
        >
          {loading && <span className="auth-btn-spinner" aria-hidden="true" />}
          <span>{loading ? 'Signing in...' : 'Sign in'}</span>
        </button>
      </form>

      <p className="auth-switch-text">
        Don&apos;t have an account?{' '}
        <Link to="/register" className="auth-switch-link">
          Create account
        </Link>
      </p>
    </AuthLayout>
  );
};

export default Login;
