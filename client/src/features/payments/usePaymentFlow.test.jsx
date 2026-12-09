import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { server } from '../../test/msw/server.js';
import { usePaymentFlow } from './usePaymentFlow.js';

vi.mock('./loadRazorpay.js', () => ({
  // Stand-in for Razorpay Checkout: immediately "completes" with a signed response.
  loadRazorpay: async () =>
    function FakeCheckout(options) {
      this.open = () =>
        options.handler({
          razorpay_order_id: 'order_test_1',
          razorpay_payment_id: 'pay_test_1',
          razorpay_signature: 'sig',
        });
    },
}));

const API = 'http://localhost:5000/api';

function mockCreateOrder() {
  server.use(
    http.post(`${API}/payments/create-order`, () =>
      HttpResponse.json({
        success: true,
        data: { razorpayOrderId: 'order_test_1', amountInPaise: 10_000, currency: 'INR', keyId: 'rzp_test' },
      })
    )
  );
}

describe('usePaymentFlow (QA-09)', () => {
  afterEach(() => vi.clearAllMocks());

  it('does not report success when the backend says the order closed and a refund was initiated', async () => {
    mockCreateOrder();
    server.use(
      http.post(`${API}/payments/verify`, () =>
        HttpResponse.json({
          success: true,
          message: 'Order was already closed; automatic refund initiated.',
          data: { status: 'refund_initiated', outcome: 'orphan_refund', order: { _id: 'o1', escrowStatus: 'cancelled' } },
        })
      )
    );
    const onFunded = vi.fn();
    const { result } = renderHook(() => usePaymentFlow({ onFunded }));

    let outcome;
    await act(async () => {
      outcome = await result.current.startPayment({ orderId: 'o1' });
    });

    expect(onFunded).not.toHaveBeenCalled();
    expect(outcome.failed).toBe(true);
    expect(outcome.refundInitiated).toBe(true);
    expect(result.current.status).toBe('failed');
    expect(result.current.message).toMatch(/refunded automatically/i);
  });

  it('reports success only for a backend-confirmed funded order', async () => {
    mockCreateOrder();
    server.use(
      http.post(`${API}/payments/verify`, () =>
        HttpResponse.json({
          success: true,
          data: { status: 'funded', order: { _id: 'o1', escrowStatus: 'funded' } },
        })
      )
    );
    const onFunded = vi.fn();
    const { result } = renderHook(() => usePaymentFlow({ onFunded }));
    let outcome;
    await act(async () => {
      outcome = await result.current.startPayment({ orderId: 'o1' });
    });
    expect(outcome.funded).toBe(true);
    expect(onFunded).toHaveBeenCalledWith({ _id: 'o1', escrowStatus: 'funded' });
    expect(result.current.status).toBe('funded');
  });
});
