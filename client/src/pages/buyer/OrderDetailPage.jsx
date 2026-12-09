import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Star, AlertTriangle, RefreshCw, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import { usePaymentFlow } from '../../features/payments/usePaymentFlow.js';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';
import DeadlineCountdown from '../../components/orders/DeadlineCountdown.jsx';
import OrderTimeline from '../../components/orders/OrderTimeline.jsx';
import OrderActionsPanel from '../../components/orders/OrderActionsPanel.jsx';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';

const OrderDetailPage = () => {
  const { id } = useParams();
  const qc = useQueryClient();
  const { user } = useSelector((s) => s.session);

  const [showReviewModal, setShowReviewModal] = useState(false);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  const { data: order, isLoading } = useQuery({
    queryKey: queryKeys.orders.detail(id),
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.ORDERS.DETAIL(id));
      return data?.data?.order || null;
    },
  });

  const { status: payStatus, message: payMessage, startPayment } = usePaymentFlow({
    onFunded: () => {
      qc.invalidateQueries({ queryKey: queryKeys.orders.detail(id) });
      qc.invalidateQueries({ queryKey: queryKeys.orders.all });
      toast.success('Payment verified and escrow funded.');
    },
    onError: (msg) => {
      toast.error(msg);
    },
  });

  if (isLoading) return <Loader text="Loading escrow order ledger..." fullPage={true} />;

  if (!order) {
    return (
      <div className="max-w-lg mx-auto bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3 my-8">
        <p className="text-sm font-bold text-slate-900">Order Not Found</p>
        <Link to="/orders" className="inline-block text-xs text-trust-600 font-semibold underline">
          Return to Orders
        </Link>
      </div>
    );
  }

  const uid = String(user?._id || user?.id || '');
  const isBuyer = Boolean(uid && String(order.buyer?._id || order.buyer) === uid);
  const isSeller = Boolean(uid && String(order.seller?._id || order.seller) === uid);
  const reviewType = isBuyer ? 'buyer_to_seller' : 'seller_to_buyer';

  const handleReviewSubmit = async (e) => {
    e.preventDefault();
    setSubmittingReview(true);
    try {
      await api.post(ENDPOINTS.REVIEWS.CREATE, {
        orderId: order._id,
        rating: Number(rating),
        type: reviewType,
        ...(comment.trim() ? { comment: comment.trim() } : {}),
      });
      toast.success('Review submitted.');
      setReviewSubmitted(true);
      setShowReviewModal(false);
      qc.invalidateQueries({ queryKey: queryKeys.orders.detail(id) });
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Could not submit review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          to={isSeller ? '/seller/orders' : '/orders'}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Orders
        </Link>
        <span className="text-[11px] font-mono text-slate-400">
          ORDER #{order._id?.slice(-8)} · v{order.stateVersion ?? 0}
        </span>
      </div>

      {/* Header Summary Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-ledger-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <EscrowBadge status={order.escrowStatus} detailed />
            </div>
            <h1 className="text-xl font-extrabold text-slate-900 mt-2">
              {order.product?.title || 'Escrow Transaction'}
            </h1>
            <p className="text-xs text-slate-500">
              Buyer: <strong className="text-slate-700">{order.buyer?.name || 'Buyer'}</strong> ·
              Seller: <strong className="text-slate-700">{order.seller?.name || 'Seller'}</strong>
            </p>
          </div>

          <div className="text-left sm:text-right font-mono space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 block">
              Gross Escrow Amount
            </span>
            <p className="text-2xl font-extrabold text-slate-900 tabular-nums">
              {formatPaise(order.amountInPaise)}
            </p>
            <p className="text-[11px] text-slate-500">
              Fee ({((order.feeBps ?? 200) / 100).toFixed(1)}%): {formatPaise(order.feeInPaise)} · Seller Net: {formatPaise(order.sellerAmountInPaise)}
            </p>
          </div>
        </div>

        {/* Active Deadlines */}
        <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
          {order.escrowStatus === 'pending' && order.reservedUntil && (
            <DeadlineCountdown deadline={order.reservedUntil} label="Reservation expires" expiredLabel="Reservation expired" />
          )}
          {order.escrowStatus === 'funded' && order.shipByAt && (
            <DeadlineCountdown deadline={order.shipByAt} label="Ship-by deadline" expiredLabel="Ship-by deadline passed (refund eligible)" />
          )}
          {order.escrowStatus === 'delivered' && order.autoReleaseAt && (
            <DeadlineCountdown deadline={order.autoReleaseAt} label="Auto-release timer" expiredLabel="Eligible for auto-release" />
          )}
        </div>

        {payMessage && (
          <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-trust-600 flex-shrink-0" />
            <span>{payMessage}</span>
          </div>
        )}
      </div>

      {/* Refund / Dispute Status Banners */}
      {order.refund && (
        <div className="bg-purple-50 border border-purple-200 rounded-2xl p-4 text-xs text-purple-900 flex items-start gap-3">
          <RefreshCw className="w-4 h-4 text-purple-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Refund Record: {order.refund.status}</p>
            <p className="mt-0.5">
              Amount: <span className="font-mono font-semibold">{formatPaise(order.refund.amountInPaise)}</span> · Reason: {order.refund.reason}
            </p>
          </div>
        </div>
      )}

      {order.dispute && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 text-xs text-red-900 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">Dispute Status: {order.dispute.status}</p>
            <p className="mt-0.5">{order.dispute.description}</p>
            {order.dispute.adminNotes && (
              <p className="mt-1 font-mono text-[11px] bg-white/70 p-2 rounded border border-red-200">
                Admin Resolution Notes: {order.dispute.adminNotes}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Order Actions Panel */}
      <OrderActionsPanel
        order={order}
        user={user}
        paymentBusy={['creating', 'verifying', 'polling'].includes(payStatus)}
        onPayNow={() =>
          startPayment({
            orderId: order._id,
            user,
            description: `Escrow Funding: ${(order.product?.title || 'Order').slice(0, 30)}`,
          })
        }
      />

      {/* Post-Release Review Button */}
      {order.escrowStatus === 'released' && (isBuyer || isSeller) && !reviewSubmitted && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 flex items-center justify-between gap-4">
          <div className="text-xs">
            <p className="font-bold text-slate-900">Leave Counterparty Rating</p>
            <p className="text-slate-500">Order settled on {formatDateTime(order.releasedAt)}.</p>
          </div>
          <button
            type="button"
            onClick={() => setShowReviewModal(true)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-semibold hover:bg-trust-700 transition"
          >
            <Star className="w-3.5 h-3.5" />
            Write Review
          </button>
        </div>
      )}

      {/* Timeline & Shipping Dossier */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-2xs">
        <h3 className="text-xs font-mono uppercase tracking-wider font-bold text-slate-500">
          Escrow Lifecycle & Delivery Details
        </h3>
        {order.delivery && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 border border-slate-200/80 rounded-xl p-3">
            <div>
              <span className="text-slate-400 font-mono text-[10px] uppercase block">Method</span>
              <span className="font-semibold capitalize text-slate-800">{order.delivery.method}</span>
            </div>
            {order.delivery.trackingId && (
              <div>
                <span className="text-slate-400 font-mono text-[10px] uppercase block">Tracking ID</span>
                <span className="font-mono font-semibold text-slate-800">{order.delivery.trackingId}</span>
              </div>
            )}
            {order.delivery.address?.city && (
              <div className="sm:col-span-2">
                <span className="text-slate-400 font-mono text-[10px] uppercase block">Destination</span>
                <span className="text-slate-700">
                  {[order.delivery.address.street, order.delivery.address.city, order.delivery.address.state, order.delivery.address.pincode]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </div>
            )}
          </div>
        )}
        <OrderTimeline order={order} />
      </div>

      <Modal
        isOpen={showReviewModal}
        onClose={() => !submittingReview && setShowReviewModal(false)}
        title="Rate Transaction Experience"
        subtitle={`Submitting ${isBuyer ? 'Buyer to Seller' : 'Seller to Buyer'} review`}
      >
        <form onSubmit={handleReviewSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Star Rating (1–5)</label>
            <select
              value={rating}
              onChange={(e) => setRating(Number(e.target.value))}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>{n} Star{n > 1 ? 's' : ''}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Review Comment (optional)</label>
            <textarea
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share feedback on communication and item accuracy..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowReviewModal(false)}
              className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingReview}
              className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
            >
              {submittingReview ? 'Submitting...' : 'Submit Review'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default OrderDetailPage;
