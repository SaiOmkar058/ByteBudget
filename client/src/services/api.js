import axios from 'axios';

const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

const api = axios.create({
  baseURL: API_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add token to requests
api.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem('token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Handle errors
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const requestUrl = error.config?.url || '';
      const message = (error.response?.data?.message || '').toLowerCase();
      const isWrongCurrentPassword =
        requestUrl.includes('/auth/password') && message.includes('current password');
      const isLoginAttempt = requestUrl.includes('/auth/login');

      if (!isWrongCurrentPassword && !isLoginAttempt) {
        localStorage.removeItem('token');
        ['monthlyBudget', 'savingsGoal', 'currency', 'theme'].forEach((key) =>
          localStorage.removeItem(key)
        );
        const publicPaths = ['/login', '/register', '/'];
        if (!publicPaths.includes(window.location.pathname)) {
          window.location.href = '/login';
        }
      }
    }
    return Promise.reject(error);
  }
);

export default api;
