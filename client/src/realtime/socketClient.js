import { useEffect, useRef } from 'react';
import { io } from 'socket.io-client';
import { useDispatch, useSelector } from 'react-redux';
import toast from 'react-hot-toast';
import { SOCKET_URL } from '../constants/index.js';
import { addNotification } from '../store/slices/ui.slice.js';
import { clearSession, refreshSession } from '../store/slices/session.slice.js';
import { queryClient } from '../api/queryClient.js';
import { queryKeys } from '../api/queryKeys.js';
import { formatPaise } from '../utils/money.js';

let activeSocket = null;
export const getActiveSocket = () => activeSocket;

export function useRealtimeSocket() {
  const dispatch = useDispatch();
  const { user, accessToken } = useSelector((s) => s.session);
  const userId = user?._id;
  const tokenRef = useRef(accessToken);

  useEffect(() => {
    tokenRef.current = accessToken;
  }, [accessToken]);

  useEffect(() => {
    if (!userId || !accessToken) return;

    const socket = io(SOCKET_URL, {
      auth: (cb) => cb({ token: tokenRef.current }),
      withCredentials: true,
    });
    activeSocket = socket;

    const invalidateOrderAndWallet = (orderId) => {
      queryClient.invalidateQueries({ queryKey: queryKeys.orders.all });
      if (orderId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.summary });
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.statement });
    };

    socket.on('ORDER_FUNDED', (data) => {
      dispatch(addNotification({ type: 'order', message: 'Payment received and secured in escrow.', data }));
      invalidateOrderAndWallet(data?.orderId);
    });

    socket.on('ORDER_DELIVERED', (data) => {
      dispatch(addNotification({ type: 'order', message: 'Order marked as delivered.', data }));
      invalidateOrderAndWallet(data?.orderId);
    });

    socket.on('ORDER_CANCELLED', (data) => {
      dispatch(addNotification({ type: 'order', message: 'Order cancelled.', data }));
      invalidateOrderAndWallet(data?.orderId);
    });

    socket.on('ORDER_RELEASED', (data) => {
      invalidateOrderAndWallet(data?.orderId);
    });

    socket.on('FUNDS_RELEASED', (data) => {
      const display = formatPaise(data?.amountInPaise);
      dispatch(addNotification({ type: 'payment', message: `${display} credited to your available balance.`, data }));
      invalidateOrderAndWallet(data?.orderId);
    });

    socket.on('ORDER_REFUNDED', (data) => {
      const display = formatPaise(data?.amountInPaise);
      dispatch(addNotification({ type: 'payment', message: `Refund initiated (${display}).`, data }));
      invalidateOrderAndWallet(data?.orderId);
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.refunds });
    });

    socket.on('PAYMENT_REFUND_INITIATED', (data) => {
      dispatch(addNotification({ type: 'payment', message: `Automatic refund initiated (${formatPaise(data?.amountInPaise)}).`, data }));
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.refunds });
    });

    socket.on('REFUND_PROCESSED', (data) => {
      dispatch(addNotification({ type: 'payment', message: `Refund processed (${formatPaise(data?.amountInPaise)}).`, data }));
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.refunds });
    });

    socket.on('PAYOUT_COMPLETED', (data) => {
      dispatch(addNotification({ type: 'payment', message: `Payout completed (${formatPaise(data?.amountInPaise)}).`, data }));
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.summary });
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.payouts });
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.statement });
    });

    socket.on('PAYOUT_FAILED', (data) => {
      dispatch(addNotification({ type: 'payment', message: 'Payout failed — balance restored to available.', data }));
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.summary });
      queryClient.invalidateQueries({ queryKey: queryKeys.wallet.payouts });
    });

    socket.on('DISPUTE_RAISED', (data) => {
      dispatch(addNotification({ type: 'dispute', message: 'Dispute raised for order.', data }));
      invalidateOrderAndWallet(data?.orderId);
      queryClient.invalidateQueries({ queryKey: queryKeys.disputes.all });
    });

    socket.on('DISPUTE_RESOLVED', (data) => {
      dispatch(addNotification({ type: 'dispute', message: `Dispute resolved in favor of ${data?.resolution}.`, data }));
      invalidateOrderAndWallet(data?.orderId);
      queryClient.invalidateQueries({ queryKey: queryKeys.disputes.all });
    });

    // NEW_MESSAGE arrives twice for an open chat: the room broadcast (full
    // message, also echoed to the sender) and the per-user notification
    // (preview only). Both refresh the cache; only the per-user one, which is
    // never sent to the author, raises a notification.
    socket.on('NEW_MESSAGE', ({ chatId, preview, senderId } = {}) => {
      if (chatId) {
        queryClient.invalidateQueries({ queryKey: queryKeys.chats.messages(chatId) });
      }
      queryClient.invalidateQueries({ queryKey: queryKeys.chats.all });
      if (preview && String(senderId) !== String(userId)) {
        dispatch(addNotification({ type: 'chat', message: `New message: ${preview.slice(0, 60)}`, data: { chatId } }));
      }
    });

    // The server disconnects sockets when the access token expires. Refreshing
    // the session issues a new token, which re-runs this effect and reconnects.
    socket.on('TOKEN_EXPIRED', () => {
      dispatch(refreshSession());
    });

    socket.on('SESSION_REVOKED', () => {
      toast.error('Your session was revoked. Please sign in again.');
      dispatch(clearSession());
      queryClient.clear();
    });

    return () => {
      socket.disconnect();
      if (activeSocket === socket) {
        activeSocket = null;
      }
    };
  }, [userId, accessToken, dispatch]);
}
