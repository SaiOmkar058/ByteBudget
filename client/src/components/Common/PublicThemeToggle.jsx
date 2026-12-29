import { useState, useEffect } from 'react';
import { FiSun, FiMoon } from 'react-icons/fi';
import { useAuth } from '../../hooks/useAuth';
import '../../styles/PublicThemeToggle.css';

const PUBLIC_THEME_KEY = 'bb_public_theme';

const readPublicTheme = () => {
  try {
    const stored = localStorage.getItem(PUBLIC_THEME_KEY);
    return stored === 'dark' || stored === 'light' ? stored : null;
  } catch {
    return null;
  }
};

const writePublicTheme = (theme) => {
  try {
    localStorage.setItem(PUBLIC_THEME_KEY, theme === 'dark' ? 'dark' : 'light');
  } catch {
    // Ignore storage access errors
  }
};

const getActiveTheme = () => {
  if (typeof document === 'undefined') return 'light';
  const attr =
    document.documentElement.getAttribute('data-theme') ||
    document.body.getAttribute('data-theme');
  if (attr === 'dark' || attr === 'light') return attr;
  const publicTheme = readPublicTheme();
  if (publicTheme) return publicTheme;
  try {
    return localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
};

const applyLocalTheme = (theme) => {
  const safeTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', safeTheme);
  document.body.setAttribute('data-theme', safeTheme);
};

/**
 * Local-only theme toggle for public pages (Landing, Login, Register).
 * Persists unauthenticated selections under a dedicated 'bb_public_theme' key so
 * AuthContext's clearPreferencesStorage() does not erase them on reload, while
 * never touching the authenticated 'theme' key or calling updatePreferences().
 */
const PublicThemeToggle = ({ className = '' }) => {
  const { user, loading } = useAuth();
  const [theme, setTheme] = useState(getActiveTheme);

  // Restore saved public theme once auth check confirms unauthenticated state.
  // When authenticated, server-saved user.preferences.theme takes precedence.
  useEffect(() => {
    if (loading || user) return;
    const savedPublic = readPublicTheme();
    if (savedPublic) {
      applyLocalTheme(savedPublic);
      setTheme(savedPublic);
    }
  }, [loading, user]);

  useEffect(() => {
    const syncTheme = () => setTheme(getActiveTheme());
    const observer = new MutationObserver(syncTheme);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
    return () => observer.disconnect();
  }, []);

  const handleToggle = () => {
    const nextTheme = theme === 'light' ? 'dark' : 'light';
    setTheme(nextTheme);
    applyLocalTheme(nextTheme);
    if (!user) {
      writePublicTheme(nextTheme);
    }
  };

  const label = `Switch to ${theme === 'light' ? 'dark' : 'light'} mode`;

  return (
    <button
      type="button"
      onClick={handleToggle}
      className={`bb-public-theme-toggle ${className}`.trim()}
      title={label}
      aria-label={label}
    >
      {theme === 'light' ? <FiMoon size={18} aria-hidden="true" /> : <FiSun size={18} aria-hidden="true" />}
    </button>
  );
};

export default PublicThemeToggle;
