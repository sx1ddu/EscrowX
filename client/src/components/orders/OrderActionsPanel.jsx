import { useState } from 'react';
import {
  CreditCard,
  CheckCircle2,
  Truck,
  XCircle,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { getAvailableOrderActions } from '../../features/orders/orderActions.js';
import { useOrderActions } from '../../features/orders/useOrderActions.js';

const DISPUTE_REASON_OPTIONS = [
  { value: 'not_received', label: 'Item Not Received' },
  { value: 'not_as_described', label: 'Not As Described' },
  { value: 'damaged', label: 'Damaged Item' },
  { value: 'counterfeit', label: 'Counterfeit / Fake' },
  { value: 'seller_unresponsive', label: 'Seller Unresponsive' },
  { value: 'buyer_unresponsive', label: 'Buyer Unresponsive' },
  { value: 'other', label: 'Other Issue' },
];

export function OrderActionsPanel({ order, user, onPayNow, paymentBusy = false }) {
  const actions = getAvailableOrderActions(order, user);
  const {
    markDelivered,
    confirmDelivery,
    cancelOrder,
    refundUnshipped,
    sellerCancel,
    openDispute,
  } = useOrderActions(order?._id);

  const [trackingId, setTrackingId] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [sellerCancelReason, setSellerCancelReason] = useState('');
  const [showSellerCancel, setShowSellerCancel] = useState(false);
  const [showDispute, setShowDispute] = useState(false);
  const [disputeReason, setDisputeReason] = useState('not_received');
  const [disputeDescription, setDisputeDescription] = useState('');
  const [feedback, setFeedback] = useState(null);

  if (!order || actions.length === 0) return null;

  const busy =
    paymentBusy ||
    markDelivered.isPending ||
    confirmDelivery.isPending ||
    cancelOrder.isPending ||
    refundUnshipped.isPending ||
    sellerCancel.isPending ||
    openDispute.isPending;

  const extractErr = (err) =>
    err?.response?.data?.message || err?.message || 'Action failed. Please try again.';

  const runAction = async (fn, successMsg) => {
    setFeedback(null);
    try {
      await fn();
      if (successMsg) setFeedback({ type: 'success', text: successMsg });
    } catch (err) {
      setFeedback({ type: 'error', text: extractErr(err) });
    }
  };

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 shadow-2xs">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-mono uppercase tracking-wider font-bold text-slate-500">
          Available Escrow Actions
        </h3>
        {busy && <span className="text-[11px] font-mono text-trust-600">Processing...</span>}
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            feedback.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="flex flex-wrap gap-2.5">
        {actions.includes('PAY') && (
          <button
            type="button"
            disabled={busy}
            onClick={onPayNow}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-trust-700 disabled:opacity-50 transition"
          >
            <CreditCard className="w-4 h-4" />
            Pay & Lock in Escrow
          </button>
        )}

        {actions.includes('CONFIRM_DELIVERY') && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(() => confirmDelivery.mutateAsync(), 'Delivery confirmed. Escrow funds released.')
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 disabled:opacity-50 transition"
          >
            <CheckCircle2 className="w-4 h-4" />
            Confirm Delivery & Release Escrow
          </button>
        )}

        {actions.includes('REFUND_UNSHIPPED') && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(
                () => refundUnshipped.mutateAsync(),
                'Refund recorded because the shipping deadline expired.'
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-purple-600 text-white text-xs font-semibold hover:bg-purple-700 disabled:opacity-50 transition"
          >
            <RefreshCw className="w-4 h-4" />
            Claim Unshipped Refund
          </button>
        )}

        {actions.includes('OPEN_DISPUTE') && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowDispute((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100 disabled:opacity-50 transition"
          >
            <AlertTriangle className="w-4 h-4" />
            {showDispute ? 'Hide Dispute Form' : 'Open Dispute'}
          </button>
        )}

        {actions.includes('SELLER_CANCEL_FUNDED') && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowSellerCancel((v) => !v)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold hover:bg-amber-100 disabled:opacity-50 transition"
          >
            <XCircle className="w-4 h-4" />
            Cancel & Refund Buyer
          </button>
        )}
      </div>

      {actions.includes('MARK_DELIVERED') && (
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={trackingId}
            onChange={(e) => setTrackingId(e.target.value)}
            placeholder="Courier tracking ID (optional)"
            className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-trust-600/20"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(
                () => markDelivered.mutateAsync({ trackingId: trackingId.trim() || undefined }),
                'Order marked as delivered.'
              )
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 transition"
          >
            <Truck className="w-4 h-4" />
            Mark Delivered
          </button>
        </div>
      )}

      {actions.includes('CANCEL_UNFUNDED') && (
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={cancelReason}
            onChange={(e) => setCancelReason(e.target.value)}
            placeholder="Cancellation reason (optional)"
            className="flex-1 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-trust-600/20"
          />
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              runAction(
                () => cancelOrder.mutateAsync({ reason: cancelReason.trim() || undefined }),
                'Order reservation cancelled.'
              )
            }
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50 transition"
          >
            <XCircle className="w-4 h-4" />
            Cancel Reservation
          </button>
        </div>
      )}

      {showSellerCancel && actions.includes('SELLER_CANCEL_FUNDED') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (sellerCancelReason.trim().length < 5) {
              setFeedback({ type: 'error', text: 'Please enter at least 5 characters explaining the cancellation.' });
              return;
            }
            runAction(async () => {
              await sellerCancel.mutateAsync({ reason: sellerCancelReason.trim() });
              setShowSellerCancel(false);
              setSellerCancelReason('');
            }, 'Funded order cancelled and buyer refund queued.');
          }}
          className="pt-3 border-t border-slate-100 space-y-2"
        >
          <label className="block text-[11px] font-semibold text-slate-700">
            Cancellation Reason (triggers full refund to buyer)
          </label>
          <textarea
            rows={2}
            value={sellerCancelReason}
            onChange={(e) => setSellerCancelReason(e.target.value)}
            placeholder="Explain why you must cancel this funded order (min 5 characters)..."
            className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-trust-600/20"
          />
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 disabled:opacity-50 transition"
          >
            Confirm Seller Cancellation
          </button>
        </form>
      )}

      {showDispute && actions.includes('OPEN_DISPUTE') && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (disputeDescription.trim().length < 20) {
              setFeedback({
                type: 'error',
                text: 'Dispute description must be at least 20 characters.',
              });
              return;
            }
            runAction(async () => {
              await openDispute.mutateAsync({
                reason: disputeReason,
                description: disputeDescription.trim(),
              });
              setShowDispute(false);
              setDisputeDescription('');
            }, 'Dispute opened and escrow frozen pending admin arbitration.');
          }}
          className="pt-3 border-t border-slate-100 space-y-3"
        >
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Dispute Reason
            </label>
            <select
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-trust-600/20"
            >
              {DISPUTE_REASON_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Detailed Description (minimum 20 characters)
            </label>
            <textarea
              rows={3}
              value={disputeDescription}
              onChange={(e) => setDisputeDescription(e.target.value)}
              placeholder="Describe the issue clearly for admin arbitration..."
              className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-trust-600/20"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="px-4 py-2 rounded-lg bg-red-600 text-white text-xs font-semibold hover:bg-red-700 disabled:opacity-50 transition"
          >
            Submit Dispute
          </button>
        </form>
      )}
    </div>
  );
}

export default OrderActionsPanel;
