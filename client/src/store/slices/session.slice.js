import { createSlice, createAsyncThunk } from '@reduxjs/toolkit';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryClient } from '../../api/queryClient.js';

export const loginUser = createAsyncThunk(
  'session/login',
  async (credentials, { rejectWithValue }) => {
    try {
      const { data } = await api.post(ENDPOINTS.AUTH.LOGIN, credentials);
      return data.data;
    } catch (err) {
      return rejectWithValue(err.response?.data?.message || 'Login failed');
    }
  }
);

export const registerUser = createAsyncThunk(
  'session/register',
  async (userData, { rejectWithValue }) => {
    try {
      const { data } = await api.post(ENDPOINTS.AUTH.REGISTER, userData);
      return data.data;
    } catch (err) {
      return rejectWithValue(err.response?.data?.message || 'Registration failed');
    }
  }
);

export const verifyOtp = createAsyncThunk(
  'session/verifyOtp',
  async ({ userId, otp }, { rejectWithValue }) => {
    try {
      const { data } = await api.post(ENDPOINTS.AUTH.VERIFY_OTP, { userId, otp });
      return data.data;
    } catch (err) {
      return rejectWithValue(err.response?.data?.message || 'OTP verification failed');
    }
  }
);

/**
 * Single-flight refresh. The refresh cookie rotates on every call and the server
 * treats a second concurrent use of the same cookie as CONCURRENT_REFRESH (409),
 * or as token theft after the grace window. App start (AuthBootstrap), the OAuth
 * callback page, the Axios 401 interceptor and React StrictMode's double effects
 * can all ask for a refresh at the same moment, so they share one request.
 */
let inFlightRefresh = null;

function refreshOnce() {
  if (!inFlightRefresh) {
    inFlightRefresh = api
      .post(ENDPOINTS.AUTH.REFRESH)
      .then(({ data }) => data.data)
      .finally(() => {
        inFlightRefresh = null;
      });
  }
  return inFlightRefresh;
}

export const refreshSession = createAsyncThunk(
  'session/refresh',
  async (_, { rejectWithValue }) => {
    try {
      return await refreshOnce();
    } catch (err) {
      return rejectWithValue({
        message: err.response?.data?.message || 'Session expired',
        code: err.response?.data?.error?.code,
      });
    }
  }
);

export const logoutUser = createAsyncThunk('session/logout', async () => {
  try {
    await api.post(ENDPOINTS.AUTH.LOGOUT);
  } catch {
    // Clear client session regardless of server response
  } finally {
    queryClient.clear();
  }
});

const sessionSlice = createSlice({
  name: 'session',
  initialState: {
    user: null,
    accessToken: null,
    sessionStatus: 'booting', // 'booting' | 'authenticated' | 'unauthenticated'
    loading: false,
    error: null,
    pendingUserId: null,
  },
  reducers: {
    setSession: (state, action) => {
      state.user = action.payload.user || null;
      if (action.payload.accessToken !== undefined) {
        state.accessToken = action.payload.accessToken;
      }
      state.sessionStatus = action.payload.user ? 'authenticated' : 'unauthenticated';
      state.error = null;
    },
    setUser: (state, action) => {
      state.user = action.payload || null;
      if (action.payload) {
        state.sessionStatus = 'authenticated';
      }
    },
    clearSession: (state) => {
      state.user = null;
      state.accessToken = null;
      state.sessionStatus = 'unauthenticated';
      state.loading = false;
    },
    clearError: (state) => {
      state.error = null;
    },
    setPendingUserId: (state, action) => {
      state.pendingUserId = action.payload;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(loginUser.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(loginUser.fulfilled, (s, a) => {
        s.loading = false;
        s.user = a.payload.user;
        s.accessToken = a.payload.accessToken;
        s.sessionStatus = 'authenticated';
        toast.success('Welcome back!');
      })
      .addCase(loginUser.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload;
        toast.error(a.payload);
      })
      .addCase(registerUser.pending, (s) => {
        s.loading = true;
        s.error = null;
      })
      .addCase(registerUser.fulfilled, (s, a) => {
        s.loading = false;
        s.pendingUserId = a.payload.userId;
      })
      .addCase(registerUser.rejected, (s, a) => {
        s.loading = false;
        s.error = a.payload;
        toast.error(a.payload);
      })
      .addCase(verifyOtp.fulfilled, (s, a) => {
        s.user = a.payload.user;
        s.accessToken = a.payload.accessToken;
        s.sessionStatus = 'authenticated';
        s.pendingUserId = null;
      })
      .addCase(refreshSession.fulfilled, (s, a) => {
        s.accessToken = a.payload.accessToken;
        if (a.payload.user) s.user = a.payload.user;
        s.sessionStatus = 'authenticated';
      })
      .addCase(refreshSession.rejected, (s, a) => {
        // Another tab/request is rotating the cookie right now: keep the current
        // session instead of logging the user out.
        if (a.payload?.code === 'CONCURRENT_REFRESH' && s.accessToken) return;
        s.user = null;
        s.accessToken = null;
        s.sessionStatus = 'unauthenticated';
      })
      .addCase(logoutUser.fulfilled, (s) => {
        s.user = null;
        s.accessToken = null;
        s.sessionStatus = 'unauthenticated';
        toast.success('Logged out.');
      });
  },
});

export const {
  setSession,
  setUser,
  clearSession,
  clearError,
  setPendingUserId,
} = sessionSlice.actions;
export default sessionSlice.reducer;
