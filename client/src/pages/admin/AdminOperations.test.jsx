import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server.js';
import { mockAdmin } from '../../test/msw/handlers.js';
import { renderWithProviders } from '../../test/testUtils.jsx';
import AdminDashboard from './AdminDashboard.jsx';
import AdminReconciliation from './AdminReconciliation.jsx';

describe('Admin Operational Screens', () => {
  it('renders GMV and Platform Revenue distinctly in AdminDashboard', async () => {
    server.use(
      http.get('http://localhost:5000/api/admin/stats', () =>
        HttpResponse.json({
          success: true,
          data: {
            users: 12,
            products: 7,
            orders: 4,
            disputes: 1,
            gmvInPaise: 500000,
            platformFeesInPaise: 10000,
          },
        })
      )
    );

    renderWithProviders(<AdminDashboard />, {
      preloadedSession: { sessionStatus: 'authenticated', user: mockAdmin, accessToken: 'adm' },
    });

    await waitFor(() => expect(screen.getByText(/Settled GMV \(Released Orders\)/i)).toBeInTheDocument());
    expect(screen.getByText(/₹5,000\.00/)).toBeInTheDocument();
    expect(screen.getByText(/₹100\.00/)).toBeInTheDocument();
  });

  it('displays R1-R9 invariant cards in AdminReconciliation', async () => {
    server.use(
      http.get('http://localhost:5000/api/admin/reconciliation', () =>
        HttpResponse.json({
          success: true,
          data: {
            report: {
              ok: true,
              ranAt: new Date().toISOString(),
              checks: [
                { id: 'R1', name: 'Trial balance', ok: true, mismatches: [] },
                { id: 'R6', name: 'Accounting equation', ok: true, mismatches: [] },
              ],
            },
          },
        })
      )
    );

    renderWithProviders(<AdminReconciliation />, {
      preloadedSession: { sessionStatus: 'authenticated', user: mockAdmin, accessToken: 'adm' },
    });

    await waitFor(() => expect(screen.getByText(/ALL INVARIANTS PASS/i)).toBeInTheDocument());
    expect(screen.getByText(/R1: Trial balance/)).toBeInTheDocument();
    expect(screen.getByText(/R6: Accounting equation/)).toBeInTheDocument();
  });
});
