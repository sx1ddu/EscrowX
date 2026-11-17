import { useCallback, useEffect, useState } from 'react';
import { useLocation, useParams, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Clock,
  Lock,
  Truck,
  CheckCircle2,
  AlertTriangle,
  Star,
  UserCheck,
  ExternalLink,
} from 'lucide-react';
import api from '../../store/api/axios.js';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import { usePayment } from '../../hooks/usePayment.js';
import toast from 'react-hot-toast';
import { setCurrentOrder, updateOrderStatus } from '../../store/slices/order.slice.js';
import { emitOrderStatus } from '../../utils/orderEvents.js';

const steps = [
  { key: 'pending',   icon: Clock,        label: 'Order Initiated',   desc: 'Awaiting payment capture' },
  { key: 'funded',    icon: Lock,         label: 'Escrow Secured',    desc: 'Capital locked in custody' },
  { key: 'delivered', icon: Truck,        label: 'Dispatched / Recv', desc: 'Item with carrier or delivered' },
  { key: 'released',  icon: CheckCircle2, label: 'Ledger Settled',    desc: 'Disbursed to merchant' },
];

const disputeReasons = [
  'Product Damaged in Transit',
  'Wrong or Inaccurate Item Received',
  'Seller Non-Responsive / Delayed Shipment',
  'Suspected Counterfeit or Fraudulent Item',
  'Other Policy Violation',
];

const OrderDetailPage = () => {
  const { id } = useParams();
  const location = useLocation();
  const dispatch = useDispatch();
  const { user } = useSelector((state) => state.auth);

  const [order, setOrder] = useState(location.state?.order || null);
  const [loading, setLoading] = useState(!location.state?.order);

  // Modals state
  const [showDisputeModal, setShowDisputeModal] = useState(false);
  const [disputeReason, setDisputeReason] = useState(disputeReasons[0]);
  const [disputeDescription, setDisputeDescription] = useState('');
  const [disputeLoading, setDisputeLoading] = useState(false);

  const [showReviewModal, setShowReviewModal] = useState(false);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);

  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelling, setCancelling] = useState(false);

  const { initiatePayment, confirmDelivery, loading: paymentLoading } = usePayment();

  const syncOrder = useCallback(
    (updatedOrder, notify = false) => {
      if (!updatedOrder?._id) return;
      setOrder((prev) => ({
        ...prev,
        ...updatedOrder,
        product: updatedOrder.product || prev?.product,
        timeline: updatedOrder.timeline || prev?.timeline,
      }));
      dispatch(setCurrentOrder(updatedOrder));
      dispatch(updateOrderStatus({ orderId: updatedOrder._id, status: updatedOrder.escrowStatus }));
      if (notify) emitOrderStatus({ order: updatedOrder });
    },
    [dispatch]
  );

  const fetchOrder = useCallback(async () => {
    try {
      const { data } = await api.get(`/orders/${id}`);
      syncOrder(data.data.order);
      return data.data.order;
    } catch {
      toast.error('Failed to retrieve order dossier.');
    } finally {
      setLoading(false);
    }
    return null;
  }, [id, syncOrder]);

  useEffect(() => {
    fetchOrder();
  }, [fetchOrder]);

  useEffect(() => {
    const handleOrderStatus = (event) => {
      if (event.detail?.orderId !== id) return;
      if (event.detail?.status === 'released') {
        setDisputeLoading(false);
      }
      if (event.detail?.status === 'disputed') {
        setDisputeLoading(false);
        setShowDisputeModal(false);
      }
      if (event.detail?.order) {
        syncOrder(event.detail.order);
        return;
      }
      fetchOrder();
    };

    window.addEventListener('escrowx:order-status', handleOrderStatus);
    return () => window.removeEventListener('escrowx:order-status', handleOrderStatus);
  }, [fetchOrder, id, syncOrder]);

  /* ── Confirm Delivery & Release Funds ── */
  const handleConfirmDelivery = async () => {
    await confirmDelivery(order._id, async (updatedOrder) => {
      syncOrder(updatedOrder);
      await fetchOrder();
    });
  };

  /* ── Cancel Order (Pending / Unpaid only) ── */
  const handleCancelOrder = async () => {
    setCancelling(true);
    try {
      const { data } = await api.patch(`/orders/${order._id}/cancel`);
      syncOrder(data.data?.order, true);
      toast.success('Order cancelled successfully.');
      setShowCancelModal(false);
      await fetchOrder();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to cancel order.');
    } finally {
      setCancelling(false);
    }
  };

  /* ── Submit Dispute ── */
  const submitDispute = async (e) => {
    e.preventDefault();
    if (disputeDescription.trim().length < 10) {
      return toast.error('Please enter at least 10 characters detailing the dispute claim.');
    }

    setDisputeLoading(true);
    try {
      const { data } = await api.post('/disputes', {
        orderId: order._id,
        reason: disputeReason,
        description: disputeDescription.trim(),
      });
      syncOrder(data.data?.order, true);
      setShowDisputeModal(false);
      setDisputeDescription('');
      toast.success(data.message || 'Dispute initiated. Escrow timer frozen for review.');
      await fetchOrder();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to initiate dispute.');
    } finally {
      setDisputeLoading(false);
    }
  };

  /* ── Submit Review ── */
  const submitReview = async (e) => {
    e.preventDefault();
    if (!reviewRating) return toast.error('Please select a star rating.');

    setReviewLoading(true);
    try {
      await api.post('/reviews', {
        orderId: order._id,
        rating: reviewRating,
        comment: reviewComment.trim(),
        type: 'buyer_to_seller',
      });
      toast.success('Merchant review recorded on the ledger! Thank you.');
      setReviewSubmitted(true);
      setShowReviewModal(false);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit review.');
    } finally {
      setReviewLoading(false);
    }
  };

  if (loading) return <Loader text="Loading transaction dossier..." fullPage={true} />;

  if (!order) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-md mx-auto my-12 shadow-sm">
        <AlertTriangle className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <h3 className="text-base font-bold text-slate-900">Order Record Not Found</h3>
        <p className="text-xs text-slate-500 mt-1 mb-5">
          This order identifier does not exist or you do not have permission to inspect this dossier.
        </p>
        <Link
          to="/orders"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition"
        >
          Return to My Orders
        </Link>
      </div>
    );
  }

  const currentStepIdx = steps.findIndex((s) => s.key === order.escrowStatus);
  const isTerminalDispute = order.escrowStatus === 'disputed' || order.escrowStatus === 'refunded';
  const isTerminalCancel = order.escrowStatus === 'cancelled';
  const isBuyer = order.buyer?._id === user?._id;

  // Determine responsible actor and next action message
  const getActionContext = () => {
    switch (order.escrowStatus) {
      case 'pending':
        return {
          title: 'Action Required: Escrow Funding',
          desc: 'Your order has been recorded. Please complete payment to lock capital in secure escrow custody.',
          badge: 'Buyer Responsibility',
          badgeColor: 'bg-amber-100 text-amber-800',
        };
      case 'funded':
        return {
          title: 'Escrow Secured: Awaiting Merchant Dispatch',
          desc: 'Funds are securely locked in isolated escrow. The seller is responsible for shipping your item.',
          badge: 'Seller Responsibility',
          badgeColor: 'bg-blue-100 text-blue-800',
        };
      case 'delivered':
        return {
          title: 'Inspection Period Active: Delivery Reported',
          desc: 'Please inspect the received package. If satisfied, confirm delivery to release funds to the seller. 7-day auto-release timer is active.',
          badge: 'Buyer Inspection Window',
          badgeColor: 'bg-purple-100 text-purple-800',
        };
      case 'released':
        return {
          title: 'Escrow Settlement Complete',
          desc: 'Delivery was confirmed. Funds have been atomically disbursed to the seller’s audited ledger wallet.',
          badge: 'Settlement Finalized',
          badgeColor: 'bg-emerald-100 text-emerald-800',
        };
      case 'disputed':
        return {
          title: 'Arbitration Active: Escrow Frozen',
          desc: 'A formal dispute has been opened. Capital release timers are frozen while administrative arbiters evaluate evidence.',
          badge: 'Administrative Review',
          badgeColor: 'bg-red-100 text-red-800',
        };
      case 'refunded':
        return {
          title: 'Escrow Refunded to Buyer',
          desc: 'Administrative arbitration ruled in favor of buyer refund. Capital returned to buyer balance.',
          badge: 'Refund Settled',
          badgeColor: 'bg-purple-100 text-purple-800',
        };
      case 'cancelled':
        return {
          title: 'Transaction Voided',
          desc: 'This order was cancelled prior to payment capture. No capital was debited.',
          badge: 'Order Cancelled',
          badgeColor: 'bg-slate-100 text-slate-700',
        };
      default:
        return {
          title: 'Transaction Status',
          desc: 'Audit trail in progress.',
          badge: 'Escrow Protocol',
          badgeColor: 'bg-slate-100 text-slate-700',
        };
    }
  };

  const actionContext = getActionContext();

  return (
    <div className="max-w-5xl mx-auto space-y-6">

      {/* ── 1. DOSSIER REFERENCE HEADER ── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-ledger-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
                Financial Transaction Dossier
              </span>
              <span className="text-slate-300">·</span>
              <span className="text-[11px] font-mono text-slate-500">
                Created {new Date(order.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-mono font-bold text-slate-900 tracking-tight mt-1">
              REF #{order._id.toUpperCase()}
            </h1>
          </div>

          <div className="flex items-center gap-3">
            <EscrowBadge status={order.escrowStatus} size="md" detailed={true} />
          </div>
        </div>
      </div>

      {/* ── 2. CONTEXTUAL NEXT REQUIRED ACTION BAR ── */}
      <div className="bg-white border-2 border-slate-900 rounded-2xl p-5 sm:p-6 shadow-ledger-md">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className={`text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded ${actionContext.badgeColor}`}>
                {actionContext.badge}
              </span>
            </div>
            <h2 className="text-base font-bold text-slate-900 tracking-tight">
              {actionContext.title}
            </h2>
            <p className="text-xs text-slate-600 max-w-xl leading-relaxed">
              {actionContext.desc}
            </p>
          </div>

          {/* Action Buttons depending on status */}
          <div className="flex flex-wrap items-center gap-2.5 flex-shrink-0">
            {order.escrowStatus === 'pending' && (
              <>
                <button
                  type="button"
                  onClick={() => initiatePayment(order._id, fetchOrder)}
                  disabled={paymentLoading}
                  className="px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs flex items-center gap-2 disabled:opacity-50"
                >
                  <Lock className="w-3.5 h-3.5 text-emerald-400" />
                  {paymentLoading ? 'Connecting to Razorpay...' : 'Fund Escrow Now'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCancelModal(true)}
                  disabled={paymentLoading}
                  className="px-4 py-2.5 border border-slate-200 text-slate-600 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
                >
                  Cancel Order
                </button>
              </>
            )}

            {(order.escrowStatus === 'funded' || order.escrowStatus === 'delivered') && (
              <>
                <button
                  type="button"
                  onClick={handleConfirmDelivery}
                  disabled={paymentLoading}
                  className="px-5 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700 transition shadow-xs flex items-center gap-2 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  {paymentLoading ? 'Settling Transaction...' : 'Confirm Delivery & Release Funds'}
                </button>
                <button
                  type="button"
                  onClick={() => setShowDisputeModal(true)}
                  disabled={paymentLoading}
                  className="px-4 py-2.5 border border-red-200 text-red-700 rounded-xl text-xs font-semibold hover:bg-red-50 transition"
                >
                  Raise Dispute
                </button>
              </>
            )}

            {order.escrowStatus === 'released' && isBuyer && !reviewSubmitted && (
              <button
                type="button"
                onClick={() => setShowReviewModal(true)}
                className="px-5 py-2.5 bg-amber-500 text-white rounded-xl text-xs font-semibold hover:bg-amber-600 transition shadow-xs flex items-center gap-2"
              >
                <Star className="w-4 h-4 fill-white" />
                Submit Seller Review
              </button>
            )}

            {order.escrowStatus === 'released' && reviewSubmitted && (
              <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg font-medium">
                ★ Review Recorded in Ledger
              </span>
            )}
          </div>
        </div>
      </div>

      {/* ── 3. ESCROW PROTOCOL PROGRESS BAR ── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono mb-6">
          Escrow Custody Milestones
        </h3>

        {!isTerminalDispute && !isTerminalCancel ? (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 relative">
            {steps.map((step, idx) => {
              const Icon = step.icon;
              const isPast = idx < currentStepIdx;
              const isCurrent = idx === currentStepIdx;

              return (
                <div
                  key={step.key}
                  className={`p-3.5 rounded-xl border transition-all ${
                    isCurrent
                      ? 'bg-trust-50/50 border-trust-600 ring-1 ring-trust-600/20'
                      : isPast
                      ? 'bg-slate-50 border-slate-200'
                      : 'bg-white border-slate-200/60 opacity-60'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-2">
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-bold ${
                        isCurrent
                          ? 'bg-slate-900 text-white'
                          : isPast
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-400'
                      }`}
                    >
                      {isPast ? <CheckCircle2 className="w-4 h-4" /> : <Icon className="w-3.5 h-3.5" />}
                    </div>
                    <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">
                      Stage 0{idx + 1}
                    </span>
                  </div>

                  <p className="text-xs font-bold text-slate-900 leading-tight">{step.label}</p>
                  <p className="text-[11px] text-slate-500 mt-0.5 leading-snug">{step.desc}</p>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 text-xs flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-5 h-5 text-red-500" />
              <div>
                <p className="font-bold text-slate-900">
                  {order.escrowStatus === 'disputed'
                    ? 'Escrow Milestone Frozen: Active Dispute Case'
                    : order.escrowStatus === 'refunded'
                    ? 'Terminal State: Refund Settled to Buyer'
                    : 'Terminal State: Order Cancelled'}
                </p>
                <p className="text-slate-500 text-[11px] mt-0.5">
                  Standard state transitions halted in accordance with dispute arbitration protocols.
                </p>
              </div>
            </div>
            <EscrowBadge status={order.escrowStatus} />
          </div>
        )}
      </div>

      {/* ── 4. MAIN DOSSIER SPLIT GRID ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">

        {/* ── Left Column: Product & Audit Log (7 cols) ── */}
        <div className="lg:col-span-7 space-y-6">

          {/* Product Overview Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Secured Asset Specification
            </h3>

            <div className="flex items-start gap-4">
              <div className="w-20 h-20 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex-shrink-0">
                <img
                  src={order.product?.images?.[0]?.url || '/placeholder.png'}
                  alt={order.product?.title || 'Product'}
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="flex-1 min-w-0">
                <span className="text-[10px] font-semibold text-trust-700 uppercase tracking-wider">
                  {order.product?.category || 'General Item'}
                </span>
                <h4 className="font-bold text-slate-900 text-base leading-snug mt-0.5">
                  {order.product?.title}
                </h4>
                <div className="flex items-center gap-3 text-xs text-slate-500 mt-2">
                  <span className="capitalize px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px]">
                    {order.product?.condition?.replace('_', ' ')}
                  </span>
                  {order.product?._id && (
                    <Link
                      to={`/products/${order.product._id}`}
                      className="text-trust-600 hover:text-trust-800 text-[11px] flex items-center gap-1 font-medium"
                    >
                      View Catalog Dossier <ExternalLink className="w-3 h-3" />
                    </Link>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Audit Timeline Ledger */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
                Audit Trail & State History
              </h3>
              <span className="text-[11px] font-mono text-slate-400">
                {order.timeline?.length || 0} Immutable Entries
              </span>
            </div>

            <div className="space-y-4 pt-2">
              {order.timeline && order.timeline.length > 0 ? (
                order.timeline.map((item, idx) => (
                  <div key={idx} className="flex items-start gap-3 text-xs">
                    <div className="w-2 h-2 rounded-full bg-slate-900 mt-1.5 flex-shrink-0 ring-4 ring-slate-100" />
                    <div className="flex-1 min-w-0 pb-3 border-b border-slate-100 last:border-b-0">
                      <p className="font-semibold text-slate-900">{item.message}</p>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] font-mono text-slate-400">
                        <span className="uppercase text-trust-600 font-medium">{item.status}</span>
                        <span>·</span>
                        <span>{new Date(item.timestamp).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-xs text-slate-400">No timeline entries recorded yet.</p>
              )}
            </div>
          </div>
        </div>

        {/* ── Right Column: Bilateral Parties & Settlement (5 cols) ── */}
        <div className="lg:col-span-5 space-y-6">

          {/* Bilateral Parties Dossier */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Bilateral Parties
            </h3>

            {/* Buyer Row */}
            <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-slate-900 text-white font-bold flex items-center justify-center text-xs">
                  {order.buyer?.name?.[0]?.toUpperCase() || 'B'}
                </div>
                <div>
                  <p className="font-bold text-slate-900">{order.buyer?.name || 'Buyer'}</p>
                  <span className="text-[10px] text-slate-500 font-mono">Purchasing Entity</span>
                </div>
              </div>
              <span className="text-[10px] bg-slate-200 text-slate-700 px-2 py-0.5 rounded font-mono font-medium">
                Buyer
              </span>
            </div>

            {/* Seller Row */}
            <div className="p-3 bg-slate-50 border border-slate-200/80 rounded-xl flex items-center justify-between text-xs">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-trust-600 text-white font-bold flex items-center justify-center text-xs">
                  {order.seller?.name?.[0]?.toUpperCase() || 'S'}
                </div>
                <div>
                  <div className="flex items-center gap-1">
                    <p className="font-bold text-slate-900">{order.seller?.name || 'Seller'}</p>
                    <UserCheck className="w-3.5 h-3.5 text-trust-600" />
                  </div>
                  <span className="text-[10px] text-slate-500 font-mono">Merchant Entity</span>
                </div>
              </div>
              <span className="text-[10px] bg-trust-100 text-trust-700 px-2 py-0.5 rounded font-mono font-medium">
                Seller
              </span>
            </div>
          </div>

          {/* Financial Settlement Ledger Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Financial Settlement Breakdown
            </h3>

            <div className="space-y-2.5 font-mono text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Gross Order Deposit:</span>
                <span className="font-bold text-slate-900">₹{order.amount?.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-slate-500 text-[11px]">
                <span>Escrow Protocol Fee (2%):</span>
                <span>₹{order.platformFee?.toLocaleString('en-IN')}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between text-slate-900 font-bold text-sm">
                <span>Seller Net Settlement:</span>
                <span className="text-emerald-700">₹{order.sellerAmount?.toLocaleString('en-IN')}</span>
              </div>
            </div>

            {/* Razorpay Gateway Reference */}
            {order.payment?.razorpayOrderId && (
              <div className="pt-3 border-t border-slate-100 text-[11px] font-mono text-slate-500 space-y-1">
                <div className="flex justify-between">
                  <span>Gateway Status:</span>
                  <span className="uppercase font-semibold text-slate-800">{order.payment.status}</span>
                </div>
                <div className="flex justify-between truncate">
                  <span>Gateway Ref:</span>
                  <span className="text-slate-700 truncate max-w-[160px]">{order.payment.razorpayOrderId}</span>
                </div>
              </div>
            )}
          </div>

          {/* Delivery & Tracking Details */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Shipping & Fulfilment
            </h3>
            <div className="space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Method:</span>
                <span className="font-semibold text-slate-900 capitalize">{order.deliveryMethod || 'Standard Shipping'}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>Carrier Tracking Ref:</span>
                <span className="font-mono text-slate-900 font-semibold">
                  {order.delivery?.trackingId || 'Not provided yet'}
                </span>
              </div>
            </div>
          </div>

        </div>

      </div>

      {/* ── MODAL: RAISE DISPUTE ── */}
      <Modal
        isOpen={showDisputeModal}
        onClose={() => !disputeLoading && setShowDisputeModal(false)}
        title="Initiate Escrow Dispute"
        subtitle={`Order #${order._id.toUpperCase()}`}
      >
        <form onSubmit={submitDispute} className="space-y-4">
          <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs text-red-800">
            <strong>Warning:</strong> Raising a dispute freezes the automated 7-day escrow timer immediately. Funds remain locked until evaluated by administrative arbiters and the Gemini AI triage model.
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Dispute Reason
            </label>
            <select
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              disabled={disputeLoading}
              className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-trust-600"
            >
              {disputeReasons.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Detailed Claim Description (min. 10 chars)
            </label>
            <textarea
              value={disputeDescription}
              onChange={(e) => setDisputeDescription(e.target.value)}
              required
              minLength={10}
              rows={4}
              disabled={disputeLoading}
              placeholder="Explain the specific issue with the product, delivery, or merchant conduct..."
              className="w-full border border-slate-200 rounded-xl p-3 text-xs text-slate-800 resize-none focus:outline-none focus:ring-2 focus:ring-trust-600"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowDisputeModal(false)}
              disabled={disputeLoading}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Dismiss
            </button>
            <button
              type="submit"
              disabled={disputeLoading}
              className="px-5 py-2 bg-red-600 text-white rounded-xl text-xs font-semibold hover:bg-red-700 transition disabled:opacity-50"
            >
              {disputeLoading ? 'Filing Claim...' : 'Freeze Escrow & Submit Dispute'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ── MODAL: SUBMIT MERCHANT REVIEW ── */}
      <Modal
        isOpen={showReviewModal}
        onClose={() => !reviewLoading && setShowReviewModal(false)}
        title="Leave Merchant Review"
        subtitle={`Transaction #${order._id.slice(-8).toUpperCase()}`}
      >
        <form onSubmit={submitReview} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
              Performance Rating
            </label>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setReviewRating(star)}
                  className="p-1 focus:outline-none transition hover:scale-110"
                >
                  <Star
                    className={`w-7 h-7 ${
                      star <= reviewRating ? 'text-amber-400 fill-amber-400' : 'text-slate-200'
                    }`}
                  />
                </button>
              ))}
              <span className="text-xs font-bold text-slate-700 ml-2 font-mono">
                {reviewRating} of 5 Stars
              </span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Feedback & Experience Comment
            </label>
            <textarea
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Describe packaging quality, shipment punctuality, and condition accuracy..."
              rows={3}
              className="w-full border border-slate-200 rounded-xl p-3 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500 resize-none"
            />
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowReviewModal(false)}
              disabled={reviewLoading}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={reviewLoading}
              className="px-5 py-2 bg-amber-500 text-white rounded-xl text-xs font-semibold hover:bg-amber-600 transition disabled:opacity-50"
            >
              {reviewLoading ? 'Recording Review...' : 'Record Review'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ── MODAL: CANCEL ORDER CONFIRMATION ── */}
      <Modal
        isOpen={showCancelModal}
        onClose={() => !cancelling && setShowCancelModal(false)}
        title="Confirm Order Cancellation"
        subtitle={`Order #${order._id.slice(-8).toUpperCase()}`}
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Are you sure you want to cancel this pending order? Since payment has not yet been captured, the order will be voided and inventory released.
          </p>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowCancelModal(false)}
              disabled={cancelling}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Keep Order
            </button>
            <button
              type="button"
              onClick={handleCancelOrder}
              disabled={cancelling}
              className="px-5 py-2 bg-red-600 text-white rounded-xl text-xs font-semibold hover:bg-red-700 transition disabled:opacity-50"
            >
              {cancelling ? 'Cancelling...' : 'Confirm Cancellation'}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default OrderDetailPage;
