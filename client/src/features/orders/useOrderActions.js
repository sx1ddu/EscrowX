import { useMutation, useQueryClient } from '@tanstack/react-query';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';

export function useOrderActions(orderId) {
  const qc = useQueryClient();

  const invalidateOrder = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.orders.detail(orderId) }),
      qc.invalidateQueries({ queryKey: queryKeys.orders.all }),
      qc.invalidateQueries({ queryKey: queryKeys.wallet.summary }),
      qc.invalidateQueries({ queryKey: queryKeys.wallet.statement }),
      qc.invalidateQueries({ queryKey: queryKeys.wallet.refunds }),
      qc.invalidateQueries({ queryKey: queryKeys.disputes.all }),
    ]);
  };

  const markDelivered = useMutation({
    mutationFn: async ({ trackingId } = {}) => {
      const { data } = await api.patch(
        ENDPOINTS.ORDERS.MARK_DELIVERED(orderId),
        trackingId ? { trackingId } : {}
      );
      return data?.data || data;
    },
    onSuccess: invalidateOrder,
  });

  const confirmDelivery = useMutation({
    mutationFn: async () => {
      const { data } = await api.post(ENDPOINTS.PAYMENTS.CONFIRM_DELIVERY(orderId), { confirm: true });
      return data?.data || data;
    },
    onSuccess: invalidateOrder,
  });

  const cancelOrder = useMutation({
    mutationFn: async ({ reason } = {}) => {
      const { data } = await api.patch(
        ENDPOINTS.ORDERS.CANCEL(orderId),
        reason ? { reason } : {}
      );
      return data?.data || data;
    },
    onSuccess: invalidateOrder,
  });

  const refundUnshipped = useMutation({
    mutationFn: async () => {
      const { data } = await api.post(ENDPOINTS.ORDERS.REFUND_UNSHIPPED(orderId), {});
      return data?.data || data;
    },
    onSuccess: invalidateOrder,
  });

  const sellerCancel = useMutation({
    mutationFn: async ({ reason }) => {
      const { data } = await api.post(ENDPOINTS.ORDERS.SELLER_CANCEL(orderId), { reason });
      return data?.data || data;
    },
    onSuccess: invalidateOrder,
  });

  const openDispute = useMutation({
    mutationFn: async ({ reason, description }) => {
      const { data } = await api.post(ENDPOINTS.DISPUTES.CREATE, {
        orderId,
        reason,
        description,
      });
      return data?.data || data;
    },
    onSuccess: invalidateOrder,
  });

  return {
    markDelivered,
    confirmDelivery,
    cancelOrder,
    refundUnshipped,
    sellerCancel,
    openDispute,
  };
}
