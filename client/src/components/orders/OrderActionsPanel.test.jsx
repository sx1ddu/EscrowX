import { describe, it, expect } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server.js';
import { mockBuyer } from '../../test/msw/handlers.js';
import { renderWithProviders } from '../../test/testUtils.jsx';
import OrderActionsPanel from './OrderActionsPanel.jsx';

describe('OrderActionsPanel', () => {
  const deliveredOrder = {
    _id: '65f000000000000000000301',
    buyer: mockBuyer._id,
    seller: '65f000000000000000000102',
    escrowStatus: 'delivered',
  };

  it('submits { confirm: true } on Confirm Delivery and reports backend error without fake success', async () => {
    const user = userEvent.setup();
    let capturedBody = null;
    server.use(
      http.post('http://localhost:5000/api/payments/confirm-delivery/65f000000000000000000301', async ({ request }) => {
        capturedBody = await request.json();
        return HttpResponse.json({ message: 'Invalid order state transition' }, { status: 409 });
      })
    );

    renderWithProviders(<OrderActionsPanel order={deliveredOrder} user={mockBuyer} />, {
      preloadedSession: { sessionStatus: 'authenticated', user: mockBuyer, accessToken: 'tok' },
    });

    await user.click(screen.getByRole('button', { name: /confirm delivery & release escrow/i }));

    await waitFor(() => expect(screen.getByText('Invalid order state transition')).toBeInTheDocument());
    expect(capturedBody).toEqual({ confirm: true });
    expect(screen.queryByText(/escrow funds released/i)).not.toBeInTheDocument();
  });

  it('enforces minimum 20-character description before submitting a dispute', async () => {
    const user = userEvent.setup();
    let disputeCalled = false;
    server.use(
      http.post('http://localhost:5000/api/disputes', async ({ request }) => {
        disputeCalled = await request.json();
        return HttpResponse.json({ success: true, data: { dispute: { _id: 'd1' } } }, { status: 201 });
      })
    );

    renderWithProviders(<OrderActionsPanel order={deliveredOrder} user={mockBuyer} />, {
      preloadedSession: { sessionStatus: 'authenticated', user: mockBuyer, accessToken: 'tok' },
    });

    await user.click(screen.getByRole('button', { name: /open dispute/i }));
    const textarea = screen.getByPlaceholderText(/describe the issue clearly/i);
    await user.type(textarea, 'Too short');
    await user.click(screen.getByRole('button', { name: /submit dispute/i }));

    expect(screen.getByText(/at least 20 characters/i)).toBeInTheDocument();
    expect(disputeCalled).toBe(false);

    await user.clear(textarea);
    await user.type(textarea, 'Package arrived with broken screen seal and missing charger.');
    await user.click(screen.getByRole('button', { name: /submit dispute/i }));

    await waitFor(() => expect(screen.getByText(/dispute opened and escrow frozen/i)).toBeInTheDocument());
    expect(disputeCalled).toEqual({
      orderId: '65f000000000000000000301',
      reason: 'not_received',
      description: 'Package arrived with broken screen seal and missing charger.',
    });
  });
});
