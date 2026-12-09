import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server.js';
import { mockSeller } from '../../test/msw/handlers.js';
import { renderWithProviders } from '../../test/testUtils.jsx';
import WalletPage from './WalletPage.jsx';

describe('Seller WalletPage', () => {
  it('renders available/reserved/in-escrow projections and submits payout with Idempotency-Key', async () => {
    const user = userEvent.setup();
    let capturedHeaders = null;
    let capturedBody = null;

    server.use(
      http.get('http://localhost:5000/api/payments/wallet', () =>
        HttpResponse.json({
          success: true,
          data: {
            wallet: {
              availableInPaise: 250000,
              reservedInPaise: 50000,
              inEscrowInPaise: 100000,
              currency: 'INR',
            },
          },
        })
      ),
      http.get('http://localhost:5000/api/payments/transactions', () =>
        HttpResponse.json({
          success: true,
          data: {
            items: [
              {
                entryId: 'je1',
                eventType: 'RELEASE',
                accountKey: `seller_available:${mockSeller._id}`,
                side: 'credit',
                amountInPaise: 250000,
                memo: 'Order released',
                createdAt: new Date().toISOString(),
              },
            ],
            nextCursor: null,
          },
        })
      ),
      http.get('http://localhost:5000/api/payments/payouts', () =>
        HttpResponse.json({
          success: true,
          data: { payouts: [], nextCursor: null },
        })
      ),
      http.post('http://localhost:5000/api/payments/payout', async ({ request }) => {
        capturedHeaders = request.headers.get('idempotency-key');
        capturedBody = await request.json();
        return HttpResponse.json({ success: true, data: { payout: { _id: 'p1', status: 'requested' } } }, { status: 201 });
      })
    );

    renderWithProviders(<WalletPage />, {
      preloadedSession: { sessionStatus: 'authenticated', user: mockSeller, accessToken: 'tok' },
    });

    await waitFor(() => expect(screen.getByText(/Escrow Wallet & Payouts/i)).toBeInTheDocument());
    expect(screen.getAllByText(/₹2,500\.00/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/₹500\.00/)).toBeInTheDocument();
    expect(screen.getByText(/₹1,000\.00/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /request bank payout/i }));
    await user.type(screen.getByPlaceholderText('0.00'), '150.00');
    await user.type(screen.getByPlaceholderText('As registered on bank account'), 'Bob Seller');
    await user.type(screen.getByPlaceholderText('HDFC0001234'), 'HDFC0001234');
    await user.type(screen.getByPlaceholderText('9–18 digits'), '123456789012');
    await user.type(screen.getByPlaceholderText('Re-enter account number'), '123456789012');

    await user.click(screen.getByRole('button', { name: /submit payout request/i }));

    await waitFor(() => expect(capturedBody).not.toBeNull());
    expect(capturedHeaders).toMatch(/^[0-9a-f-]{36}$/i);
    expect(capturedBody).toEqual({
      amountInPaise: 15000,
      bankAccount: {
        holderName: 'Bob Seller',
        ifsc: 'HDFC0001234',
        accountNumber: '123456789012',
      },
    });
  });
});
