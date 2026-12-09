import { useState, useRef, useEffect } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryClient } from '../../api/queryClient.js';
import { queryKeys } from '../../api/queryKeys.js';
import { loadRazorpay } from './loadRazorpay.js';

export function usePaymentFlow({ onFunded, onError } = {}) {
  const [status, setStatus] = useState('idle'); // 'idle' | 'creating' | 'checkout' | 'verifying' | 'pending_confirmation' | 'funded' | 'failed'
  const [message, setMessage] = useState('');
  const pollingRef = useRef(false);

  // Stop polling if the component using the hook unmounts mid-confirmation.
  useEffect(() => () => {
    pollingRef.current = false;
  }, []);

  const pollOrderFunded = async (orderId) => {
    pollingRef.current = true;
    const maxAttempts = 20;
    for (let i = 0; i < maxAttempts && pollingRef.current; i += 1) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        const { data } = await api.get(ENDPOINTS.ORDERS.DETAIL(orderId));
        const ord = data?.data?.order;
        if (ord && ['funded', 'delivered', 'released'].includes(ord.escrowStatus)) {
          setStatus('funded');
          setMessage('Payment confirmed and held in escrow.');
          toast.success('Payment confirmed! Funds are secured in escrow.');
          queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
          queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
          onFunded?.(ord);
          return ord;
        }
        if (ord && ['cancelled', 'refunded'].includes(ord.escrowStatus)) {
          setStatus('failed');
          setMessage('Order was closed; any captured payment will be refunded automatically.');
          return null;
        }
      } catch {
        // Retry next interval
      }
    }
    return null;
  };

  const startPayment = async ({ orderId, user, description = 'EscrowX Secure Purchase' }) => {
    setStatus('creating');
    setMessage('Creating secure payment attempt...');
    try {
      const RazorpayCtor = await loadRazorpay();
      if (!RazorpayCtor) throw new Error('Razorpay checkout SDK unavailable.');

      const { data } = await api.post(ENDPOINTS.PAYMENTS.CREATE_ORDER, { orderId });
      const { razorpayOrderId, amountInPaise, currency, keyId } = data.data;

      setStatus('checkout');
      setMessage('Waiting for payment authorization...');

      return new Promise((resolve) => {
        const rzp = new RazorpayCtor({
          key: keyId,
          amount: amountInPaise,
          currency: currency || 'INR',
          name: 'EscrowX',
          description,
          order_id: razorpayOrderId,
          prefill: {
            name: user?.name || '',
            email: user?.email || '',
          },
          theme: { color: '#4f46e5' },
          modal: {
            ondismiss: () => {
              setStatus('idle');
              setMessage('');
              resolve({ dismissed: true });
            },
          },
          handler: async (response) => {
            setStatus('verifying');
            setMessage('Verifying payment with gateway...');
            try {
              const verifyRes = await api.post(ENDPOINTS.PAYMENTS.VERIFY, {
                razorpay_order_id: response.razorpay_order_id,
                razorpay_payment_id: response.razorpay_payment_id,
                razorpay_signature: response.razorpay_signature,
              });
              const payload = verifyRes.data?.data;
              if (verifyRes.status === 202 || payload?.status === 'pending_confirmation' || payload?.status === 'awaiting_capture') {
                setStatus('pending_confirmation');
                setMessage('Payment received — confirming with bank...');
                const toastId = toast.loading('Confirming payment status with gateway...');
                const fundedOrder = await pollOrderFunded(orderId);
                toast.dismiss(toastId);
                if (!fundedOrder) {
                  setMessage('Still confirming with the gateway. Your order page will update automatically.');
                }
                resolve({ pending: !fundedOrder, order: fundedOrder });
                return;
              }
              // Only the backend's "funded" outcome means money is held in escrow.
              // "refund_initiated" means the order had already closed and the
              // captured payment is being returned: never show that as success.
              if (payload?.status !== 'funded') {
                const msg =
                  payload?.status === 'refund_initiated'
                    ? 'This order had already closed. Your payment is being refunded automatically.'
                    : verifyRes.data?.message || 'Payment could not be applied to this order.';
                setStatus('failed');
                setMessage(msg);
                toast.error(msg);
                queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
                queryClient.invalidateQueries({ queryKey: queryKeys.wallet.refunds });
                onError?.(msg);
                resolve({ failed: true, refundInitiated: payload?.status === 'refund_initiated', error: msg });
                return;
              }
              setStatus('funded');
              setMessage('Payment verified. Funds held in escrow.');
              toast.success('Payment secured in EscrowX!');
              queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
              queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
              onFunded?.(payload?.order);
              resolve({ funded: true, order: payload?.order });
            } catch (err) {
              const msg = err.response?.data?.message || 'Payment verification failed.';
              setStatus('failed');
              setMessage(msg);
              toast.error(msg);
              onError?.(msg);
              resolve({ failed: true, error: msg });
            }
          },
        });
        rzp.open();
      });
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Unable to initiate payment.';
      setStatus('failed');
      setMessage(msg);
      toast.error(msg);
      onError?.(msg);
      return { failed: true, error: msg };
    }
  };

  return { status, message, startPayment, reset: () => { pollingRef.current = false; setStatus('idle'); setMessage(''); } };
}
