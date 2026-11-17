import { useEffect, useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import {
  ShoppingCart,
  Truck,
  Search,
  ChevronRight,
} from 'lucide-react';
import { fetchMyOrders } from '../../store/slices/order.slice.js';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';
import Loader from '../../components/common/Loader.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import Modal from '../../components/common/Modal.jsx';
import api from '../../store/api/axios.js';
import toast from 'react-hot-toast';

const statusTabs = [
  { key: 'all', label: 'All Orders' },
  { key: 'funded', label: 'Action Required (Funded)' },
  { key: 'delivered', label: 'Shipped / Delivered' },
  { key: 'released', label: 'Settled to Wallet' },
  { key: 'disputed', label: 'Under Dispute' },
];

const SellerOrders = () => {
  const dispatch = useDispatch();
  const { orders, loading } = useSelector((s) => s.orders);

  const [activeTab, setActiveTab] = useState('all');
  const [search, setSearch] = useState('');

  // Shipping confirmation modal
  const [shippingOrderId, setShippingOrderId] = useState(null);
  const [trackingId, setTrackingId] = useState('');
  const [submittingShipment, setSubmittingShipment] = useState(false);

  useEffect(() => {
    dispatch(fetchMyOrders({ role: 'seller', limit: 50 }));
  }, [dispatch]);

  const openShippingModal = (orderId) => {
    setShippingOrderId(orderId);
    setTrackingId('');
  };

  const handleMarkDelivered = async (e) => {
    e.preventDefault();
    if (!shippingOrderId) return;

    setSubmittingShipment(true);
    try {
      await api.patch(`/orders/${shippingOrderId}/mark-delivered`, {
        trackingId: trackingId.trim(),
      });
      toast.success('Order marked as delivered! 7-day buyer review timer initiated.');
      setShippingOrderId(null);
      dispatch(fetchMyOrders({ role: 'seller' }));
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update order state.');
    } finally {
      setSubmittingShipment(false);
    }
  };

  const filteredOrders = orders.filter((order) => {
    const matchesTab = activeTab === 'all' || order.escrowStatus === activeTab;
    const matchesSearch =
      !search.trim() ||
      order.product?.title?.toLowerCase().includes(search.toLowerCase()) ||
      order._id?.toLowerCase().includes(search.toLowerCase()) ||
      order.buyer?.name?.toLowerCase().includes(search.toLowerCase());
    return matchesTab && matchesSearch;
  });

  if (loading) return <Loader text="Loading orders received..." fullPage={true} />;

  return (
    <div className="space-y-6">

      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-trust-600" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Order Fulfilment Registry
          </span>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          Orders Received
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Process shipments for buyer-funded orders, record carrier tracking, and verify payouts.
        </p>
      </div>

      {/* Filter Tabs & Search */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar">
            {statusTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setActiveTab(tab.key)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition ${
                  activeTab === tab.key
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by buyer or product..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600 transition"
            />
          </div>
        </div>
      </div>

      {/* Orders List */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title={search ? 'No matching orders located' : 'No sales orders yet'}
          description={
            search
              ? 'No orders match your filter criteria.'
              : 'Orders placed by buyers will appear here with isolated escrow protection.'
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const product = order.product || {};
            const buyer = order.buyer || {};
            const price = Number(order.amount || 0);
            const sellerYield = order.sellerAmount || Math.round(price * 0.98);

            return (
              <div
                key={order._id}
                className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-2xs hover:border-slate-300 transition"
              >
                {/* Product & Buyer Details */}
                <Link
                  to={`/orders/${order._id}`}
                  className="flex items-center gap-4 min-w-0 flex-1 group"
                >
                  <img
                    src={product.images?.[0]?.url || '/placeholder.png'}
                    alt=""
                    className="w-16 h-16 rounded-xl object-cover bg-slate-100 border border-slate-200 flex-shrink-0 group-hover:scale-102 transition"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-semibold text-slate-400">
                        REF #{order._id.slice(-8).toUpperCase()}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-[11px] font-mono text-slate-400">
                        {new Date(order.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>

                    <h3 className="font-bold text-slate-900 text-sm truncate group-hover:text-trust-700 transition mt-0.5">
                      {product.title || 'Product'}
                    </h3>

                    <p className="text-xs text-slate-500 mt-0.5">
                      Buyer: <strong className="text-slate-700">{buyer.name || 'Anonymous Buyer'}</strong>
                    </p>
                  </div>
                </Link>

                {/* Status, Yield & Fulfilment Action */}
                <div className="flex flex-wrap sm:flex-nowrap items-center justify-between md:justify-end gap-4 border-t md:border-t-0 pt-3 md:pt-0 border-slate-100 flex-shrink-0">
                  <div className="text-left md:text-right font-mono">
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-medium">
                      Net Payout Yield
                    </span>
                    <p className="text-base font-extrabold text-slate-900 tabular-nums">
                      ₹{sellerYield.toLocaleString('en-IN')}
                    </p>
                    <span className="text-[10px] text-slate-400">Gross: ₹{price.toLocaleString('en-IN')}</span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <EscrowBadge status={order.escrowStatus} size="sm" />

                    {order.escrowStatus === 'funded' && (
                      <button
                        type="button"
                        onClick={() => openShippingModal(order._id)}
                        className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs flex items-center gap-1.5"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        Mark Dispatched
                      </button>
                    )}

                    <Link
                      to={`/orders/${order._id}`}
                      className="p-2 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                      title="Inspect full dossier"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── MODAL: MARK DISPATCHED WITH TRACKING NUMBER ── */}
      <Modal
        isOpen={!!shippingOrderId}
        onClose={() => !submittingShipment && setShippingOrderId(null)}
        title="Confirm Shipment Dispatch"
        subtitle={`Order #${shippingOrderId?.slice(-8).toUpperCase()}`}
      >
        <form onSubmit={handleMarkDelivered} className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            By marking this order as delivered or dispatched, the buyer will be prompted to inspect the goods. The 7-day auto-release timer will activate.
          </p>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Carrier Tracking Reference / AWB (Optional)
            </label>
            <input
              type="text"
              value={trackingId}
              onChange={(e) => setTrackingId(e.target.value)}
              placeholder="e.g. BlueDart #8372619, DTDC, IndiaPost"
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-trust-600"
            />
            <span className="text-[11px] text-slate-400 mt-1 block">
              Providing a valid tracking number protects your seller rating during disputes.
            </span>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShippingOrderId(null)}
              disabled={submittingShipment}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingShipment}
              className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition disabled:opacity-50"
            >
              {submittingShipment ? 'Updating Ledger...' : 'Confirm Dispatch'}
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
};

export default SellerOrders;
