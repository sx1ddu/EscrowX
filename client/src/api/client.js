import axios from 'axios';
import { API_URL } from '../constants/index.js';

const api = axios.create({
  baseURL: API_URL,
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});

let authHooks = {
  getAccessToken: () => null,
  refreshToken: async () => null,
  onSessionExpired: () => {},
};

export function configureApiAuth(hooks) {
  authHooks = { ...authHooks, ...hooks };
}

let refreshPromise = null;

api.interceptors.request.use((config) => {
  const token = authHooks.getAccessToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  const url = String(config.url || '');
  if (url.includes('/auth/refresh-token') || url.includes('/auth/logout')) {
    config.headers = config.headers || {};
    config.headers['X-EscrowX-CSRF'] = '1';
  }
  return config;
});

const NO_REFRESH_PATHS = [
  '/auth/refresh-token',
  '/auth/login',
  '/auth/register',
  '/auth/verify-otp',
  '/auth/forgot-password',
  '/auth/reset-password',
];

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const original = error.config;
    const status = error.response?.status;
    const code = error.response?.data?.error?.code;
    const url = String(original?.url || '');

    if (status === 403 && code === 'ACCOUNT_BANNED') {
      authHooks.onSessionExpired();
      return Promise.reject(error);
    }

    const skipRefresh = NO_REFRESH_PATHS.some((p) => url.includes(p));
    if (status === 401 && original && !original._retry && !skipRefresh) {
      if (code === 'SESSION_REVOKED') {
        authHooks.onSessionExpired();
        return Promise.reject(error);
      }

      original._retry = true;
      try {
        if (!refreshPromise) {
          refreshPromise = authHooks.refreshToken().finally(() => {
            refreshPromise = null;
          });
        }
        const nextToken = await refreshPromise;
        if (!nextToken) {
          authHooks.onSessionExpired();
          return Promise.reject(error);
        }
        original.headers = original.headers || {};
        original.headers.Authorization = `Bearer ${nextToken}`;
        return api(original);
      } catch (refreshErr) {
        authHooks.onSessionExpired();
        return Promise.reject(refreshErr);
      }
    }

    return Promise.reject(error);
  }
);

export default api;
