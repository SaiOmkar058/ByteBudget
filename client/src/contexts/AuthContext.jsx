import { useState, useEffect, createContext } from 'react';
import api from '../services/api';

const PREFERENCE_KEYS = ['monthlyBudget', 'savingsGoal', 'currency', 'theme'];

const applyTheme = (theme = 'light') => {
  const safeTheme = theme === 'dark' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', safeTheme);
  document.body.setAttribute('data-theme', safeTheme);
};

const syncPreferencesToStorage = (preferences) => {
  if (!preferences || typeof preferences !== 'object') return;
  PREFERENCE_KEYS.forEach((key) => {
    if (!Object.prototype.hasOwnProperty.call(preferences, key)) return;
    const value = preferences[key];
    if (value === null || value === undefined || value === '') {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, String(value));
    }
  });
};

const clearPreferencesStorage = () => {
  PREFERENCE_KEYS.forEach((key) => localStorage.removeItem(key));
};

// The context is intentionally exported for the useAuth hook.
// eslint-disable-next-line react-refresh/only-export-components
export const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    checkAuth();
  }, []);

  // Sync theme when user preferences change
  useEffect(() => {
    const theme = user?.preferences?.theme || localStorage.getItem('theme') || 'light';
    applyTheme(theme);
  }, [user]);

  // Check if user is already logged in
  const checkAuth = async () => {
    const token = localStorage.getItem('token');
    if (token) {
      try {
        const response = await api.get('/auth/me', {
          headers: { Authorization: `Bearer ${token}` }
        });
        setUser(response.data);
        clearPreferencesStorage();
        syncPreferencesToStorage(response.data.preferences);
      } catch (error) {
        console.error('Auth check failed:', error);
        localStorage.removeItem('token');
        clearPreferencesStorage();
        setUser(null);
      }
    } else {
      clearPreferencesStorage();
      setUser(null);
    }
    setLoading(false);
  };

  // Login function
  const login = async (email, password) => {
    const response = await api.post('/auth/login', { email, password });
    localStorage.setItem('token', response.data.token);
    clearPreferencesStorage();
    syncPreferencesToStorage(response.data.preferences);
    setUser(response.data);
    return response.data;
  };

  // Register function
  const register = async (name, email, password) => {
    const response = await api.post('/auth/register', { name, email, password });
    localStorage.setItem('token', response.data.token);
    clearPreferencesStorage();
    syncPreferencesToStorage(response.data.preferences);
    setUser(response.data);
    return response.data;
  };

  // Logout function
  const logout = () => {
    localStorage.removeItem('token');
    clearPreferencesStorage();
    applyTheme('light');
    setUser(null);
  };

  const updateUser = (updatedUser) => {
    setUser((currentUser) => ({ ...currentUser, ...updatedUser }));
  };

  const updatePreferences = async (newPreferences) => {
    const response = await api.put('/auth/preferences', newPreferences);
    const serverPrefs = response.data?.preferences;
    setUser((currentUser) => ({
      ...currentUser,
      ...response.data,
      preferences: serverPrefs,
    }));
    syncPreferencesToStorage(serverPrefs);
    if (serverPrefs?.theme) {
      applyTheme(serverPrefs.theme);
    }
    return response.data;
  };

  return (
    <AuthContext.Provider value={{ user, login, register, logout, updateUser, updatePreferences, loading }}>
      {children}
    </AuthContext.Provider>
  );
};
