import { render } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import sessionReducer from '../store/slices/session.slice.js';
import uiReducer from '../store/slices/ui.slice.js';
import { configureApiAuth } from '../api/client.js';

export function makeTestStore(preloadedSession = {}) {
  return configureStore({
    reducer: {
      session: sessionReducer,
      ui: uiReducer,
    },
    preloadedState: {
      session: {
        user: null,
        accessToken: null,
        sessionStatus: 'unauthenticated',
        loading: false,
        error: null,
        pendingUserId: null,
        ...preloadedSession,
      },
    },
  });
}

export function renderWithProviders(
  ui,
  { route = '/', preloadedSession = {}, store = makeTestStore(preloadedSession) } = {}
) {
  configureApiAuth({
    getAccessToken: () => store.getState().session.accessToken,
    refreshToken: async () => null,
    onSessionExpired: () => {},
  });

  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: 0 },
      mutations: { retry: false },
    },
  });

  return {
    store,
    qc,
    ...render(
      <Provider store={store}>
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>
        </QueryClientProvider>
      </Provider>
    ),
  };
}
