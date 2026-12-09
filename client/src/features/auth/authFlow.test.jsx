import { describe, it, expect, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes } from 'react-router-dom';
import { server } from '../../test/msw/server.js';
import { mockBuyer, mockSeller } from '../../test/msw/handlers.js';
import { renderWithProviders } from '../../test/testUtils.jsx';
import LoginPage from '../../pages/auth/LoginPage.jsx';
import OAuthCallback from '../../pages/auth/OAuthCallback.jsx';
import ProtectedRoute from '../../components/auth/ProtectedRoute.jsx';
import RoleRoute from '../../components/auth/RoleRoute.jsx';

describe('Client Auth, Cookie Refresh & Route Guards', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('logs in via LoginPage, keeps token out of localStorage, and populates Redux session', async () => {
    const user = userEvent.setup();
    const { store } = renderWithProviders(
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/" element={<div>Marketplace Home</div>} />
      </Routes>,
      { route: '/login' }
    );

    await user.type(screen.getByPlaceholderText('name@example.com'), 'buyer@example.com');
    await user.type(screen.getByPlaceholderText('••••••••'), 'password123');
    await user.click(screen.getByRole('button', { name: /authenticate & continue/i }));

    await waitFor(() => expect(screen.getByText('Marketplace Home')).toBeInTheDocument());
    expect(store.getState().session.accessToken).toBe('mock-access-buyer');
    expect(store.getState().session.user.email).toBe('buyer@example.com');
    expect(localStorage.getItem('accessToken')).toBeNull();
  });

  it('completes OAuthCallback by calling refresh cookie endpoint without reading URL token', async () => {
    server.use(
      http.post('http://localhost:5000/api/auth/refresh-token', () =>
        HttpResponse.json({
          success: true,
          data: { user: mockSeller, accessToken: 'oauth-access-token' },
        })
      )
    );

    const { store } = renderWithProviders(
      <Routes>
        <Route path="/auth/callback" element={<OAuthCallback />} />
        <Route path="/" element={<div>Logged In Workspace</div>} />
      </Routes>,
      { route: '/auth/callback' }
    );

    await waitFor(() => expect(screen.getByText('Logged In Workspace')).toBeInTheDocument());
    expect(store.getState().session.accessToken).toBe('oauth-access-token');
    expect(store.getState().session.sessionStatus).toBe('authenticated');
  });

  it('redirects unauthenticated users out of ProtectedRoute and restricts RoleRoute', () => {
    renderWithProviders(
      <Routes>
        <Route path="/login" element={<div>Login Screen</div>} />
        <Route
          path="/orders"
          element={
            <ProtectedRoute>
              <div>Orders Secret</div>
            </ProtectedRoute>
          }
        />
      </Routes>,
      { route: '/orders', preloadedSession: { sessionStatus: 'unauthenticated', user: null } }
    );
    expect(screen.getByText('Login Screen')).toBeInTheDocument();

    renderWithProviders(
      <Routes>
        <Route path="/" element={<div>Denied Redirect</div>} />
        <Route
          path="/admin"
          element={
            <RoleRoute roles={['admin']}>
              <div>Admin Secret</div>
            </RoleRoute>
          }
        />
      </Routes>,
      {
        route: '/admin',
        preloadedSession: {
          sessionStatus: 'authenticated',
          user: mockBuyer,
          accessToken: 'tok',
        },
      }
    );
    expect(screen.getByText('Denied Redirect')).toBeInTheDocument();
  });
});
