import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { FiPieChart, FiEye, FiEyeOff, FiAlertTriangle, FiCheckCircle } from 'react-icons/fi';
import { useAuth } from '../hooks/useAuth';
import AuthLayout from '../components/Auth/AuthLayout';
import '../styles/Auth.css';

const Register = () => {
  const [formData, setFormData] = useState({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: '', message: '' });

  const { register } = useAuth();
  const navigate = useNavigate();
  const submittingRef = useRef(false);
  const redirectTimerRef = useRef(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
        redirectTimerRef.current = null;
      }
    };
  }, []);

  const handleChange = (e) => {
    if (status.message) setStatus({ type: '', message: '' });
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

    // Validation
    if (!formData.name || !formData.email || !formData.password || !formData.confirmPassword) {
      setStatus({ type: 'error', message: 'Please fill in all fields' });
      return;
    }

    if (formData.password !== formData.confirmPassword) {
      setStatus({ type: 'error', message: 'Passwords do not match' });
      return;
    }

    if (formData.password.length < 6) {
      setStatus({ type: 'error', message: 'Password must be at least 6 characters' });
      return;
    }

    submittingRef.current = true;
    setLoading(true);
    setStatus({ type: '', message: '' });

    try {
      await register(formData.name, formData.email, formData.password);
      if (!isMountedRef.current) {
        return;
      }
      setStatus({
        type: 'success',
        message: 'Account created successfully! Redirecting to your dashboard...',
      });
      if (redirectTimerRef.current) {
        clearTimeout(redirectTimerRef.current);
      }
      // Delay redirect to allow user to see success message
      redirectTimerRef.current = setTimeout(() => {
        redirectTimerRef.current = null;
        if (isMountedRef.current) {
          navigate('/dashboard');
        }
      }, 1000);
    } catch (err) {
      if (!isMountedRef.current) {
        return;
      }
      setStatus({
        type: 'error',
        message: err.response?.data?.message || 'Registration failed. Please try again.',
      });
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
        <h1 className="auth-title">Create your account</h1>
        <p className="auth-subtitle">Start tracking your income, spending, and budgets.</p>
      </div>

      {status.message && (
        <div
          className={`auth-alert ${status.type}`}
          role={status.type === 'error' ? 'alert' : 'status'}
          aria-live={status.type === 'error' ? 'assertive' : 'polite'}
        >
          <span className="alert-icon" aria-hidden="true">
            {status.type === 'success' ? <FiCheckCircle size={16} /> : <FiAlertTriangle size={16} />}
          </span>
          <span>{status.message}</span>
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="auth-form"
      >
        <div className="form-group">
          <label htmlFor="name" className="form-label">
            Full Name
          </label>
          <input
            type="text"
            id="name"
            name="name"
            className="form-input"
            value={formData.name}
            onChange={handleChange}
            required
            placeholder="John Doe"
            autoComplete="name"
          />
        </div>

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
              placeholder="Create a password"
              minLength="6"
              autoComplete="new-password"
              aria-describedby="register-password-hint"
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
          <p id="register-password-hint" className="auth-field-hint">
            Must be at least 6 characters.
          </p>
        </div>

        <div className="form-group">
          <label htmlFor="confirmPassword" className="form-label">
            Confirm Password
          </label>
          <div className="auth-password-wrap">
            <input
              type={showConfirmPassword ? 'text' : 'password'}
              id="confirmPassword"
              name="confirmPassword"
              className="form-input"
              value={formData.confirmPassword}
              onChange={handleChange}
              required
              placeholder="Re-enter your password"
              autoComplete="new-password"
            />
            <button
              type="button"
              className="auth-password-toggle"
              onClick={() => setShowConfirmPassword((prev) => !prev)}
              aria-label={showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'}
            >
              {showConfirmPassword ? <FiEyeOff size={18} aria-hidden="true" /> : <FiEye size={18} aria-hidden="true" />}
            </button>
          </div>
        </div>

        <button
          id="submit-register"
          name="submit-register"
          type="submit"
          className="btn btn-primary btn-block auth-submit-btn"
          disabled={loading}
          aria-busy={loading}
        >
          {loading && <span className="auth-btn-spinner" aria-hidden="true" />}
          <span>{loading ? 'Creating account...' : 'Create Account'}</span>
        </button>
      </form>

      <p className="auth-switch-text">
        Already have an account?{' '}
        <Link to="/login" className="auth-switch-link">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
};

export default Register;
