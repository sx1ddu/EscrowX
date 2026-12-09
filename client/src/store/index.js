import { configureStore } from '@reduxjs/toolkit';
import sessionReducer, {
  clearSession,
  refreshSession,
} from './slices/session.slice.js';
import uiReducer from './slices/ui.slice.js';
import { configureApiAuth } from '../api/client.js';
import { queryClient } from '../api/queryClient.js';

export const store = configureStore({
  reducer: {
    session: sessionReducer,
    ui: uiReducer,
  },
});

configureApiAuth({
  getAccessToken: () => store.getState().session.accessToken,
  refreshToken: async () => {
    const result = await store.dispatch(refreshSession());
    if (refreshSession.fulfilled.match(result)) {
      return result.payload.accessToken;
    }
    return null;
  },
  onSessionExpired: () => {
    store.dispatch(clearSession());
    queryClient.clear();
  },
});

export default store;
