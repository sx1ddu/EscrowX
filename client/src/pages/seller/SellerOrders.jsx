import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ShoppingCart, Truck, Search, ChevronRight } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';
import Loader from '../../components/common/Loader.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import Modal from '../../components/common/Modal.jsx';

const statusTabs = [
  { key: 'all', label: 'All Orders' },
  { key: 'funded', label: 'Action Required (Funded)' },
  { key: 'delivered', label: 'Shipped / Delivered' },
  { key: 'released', label: 'Settled to Wallet' },
  { key: 'disputed', label: 'Under Dispute' },
  { key: 'refunded', label: 'Refunded' },
];

const SellerOrders = () => {
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState('all');
  const [search, setSearch] = useState('');
  const [cursorStack, setCursorStack] = useState([]);
  const currentCursor = cursorStack[cursorStack.length - 1];

  const [shippingOrderId, setShippingOrderId] = useState(null);
  const [trackingId, setTrackingId] = useState('');
  const [submittingShipment, setSubmittingShipment] = useState(false);

  const queryParams = {
    role: 'seller',
    limit: 20,
    ...(activeTab !== 'all' ? { status: activeTab } : {}),
    ...(currentCursor ? { cursor: currentCursor } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.orders.list(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.ORDERS.MY, { params: queryParams });
      return res?.data || res;
    },
  });

  const orders = data?.orders || data?.items || [];
  const nextCursor = data?.nextCursor || null;

  const handleMarkDelivered = async (e) => {
    e.preventDefault();
    if (!shippingOrderId) return;
    setSubmittingShipment(true);
    try {
      await api.patch(ENDPOINTS.ORDERS.MARK_DELIVERED(shippingOrderId), {
        ...(trackingId.trim() ? { trackingId: trackingId.trim() } : {}),
      });
      toast.success('Order marked as delivered! Inspection window started.');
      setShippingOrderId(null);
      setTrackingId('');
      await qc.invalidateQueries({ queryKey: queryKeys.orders.all });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update order state.');
    } finally {
      setSubmittingShipment(false);
    }
  };

  const filteredOrders = orders.filter((order) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      order.product?.title?.toLowerCase().includes(q) ||
      order._id?.toLowerCase().includes(q) ||
      order.buyer?.name?.toLowerCase().includes(q)
    );
  });

  if (isLoading) return <Loader text="Loading orders received..." fullPage={true} />;

  return (
    <div className="space-y-6">
      <div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
          Order Fulfilment Registry
        </span>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          Orders Received
        </h1>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0">
          {statusTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => {
                setActiveTab(tab.key);
                setCursorStack([]);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap ${
                activeTab === tab.key ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search order ID, product, buyer..."
            className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50"
          />
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={ShoppingCart}
          title="No seller orders found"
          description="Incoming funded escrow purchases will appear here for fulfillment."
        />
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => (
            <div
              key={order._id}
              className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Link to={`/orders/${order._id}`} className="text-sm font-bold text-slate-900 hover:text-trust-700 truncate">
                    {order.product?.title || 'Order'}
                  </Link>
                  <EscrowBadge status={order.escrowStatus} size="xs" />
                </div>
                <p className="text-[11px] font-mono text-slate-500">
                  #{order._id?.slice(-8)} · Buyer: {order.buyer?.name || 'Buyer'} · {formatDateTime(order.createdAt)}
                </p>
              </div>

              <div className="flex items-center gap-3">
                <div className="text-right font-mono">
                  <p className="text-sm font-extrabold text-slate-900">{formatPaise(order.sellerAmountInPaise)}</p>
                  <p className="text-[10px] text-slate-400">Net of {formatPaise(order.feeInPaise)} fee</p>
                </div>

                {order.escrowStatus === 'funded' && (
                  <button
                    type="button"
                    onClick={() => {
                      setShippingOrderId(order._id);
                      setTrackingId('');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    Ship
                  </button>
                )}

                <Link
                  to={`/orders/${order._id}`}
                  className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
                  title="Open order detail"
                >
                  <ChevronRight className="w-4 h-4" />
                </Link>
              </div>
            </div>
          ))}

          <PaginationBar
            hasPrev={cursorStack.length > 0}
            hasNext={Boolean(nextCursor)}
            count={filteredOrders.length}
            onPrev={() => setCursorStack((s) => s.slice(0, -1))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(shippingOrderId)}
        onClose={() => !submittingShipment && setShippingOrderId(null)}
        title="Mark Order Delivered"
        subtitle="Enter optional carrier tracking reference to notify the buyer."
      >
        <form onSubmit={handleMarkDelivered} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Tracking Number (Optional)</label>
            <input
              type="text"
              value={trackingId}
              onChange={(e) => setTrackingId(e.target.value)}
              placeholder="e.g. BLUEDART-883492"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShippingOrderId(null)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={submittingShipment} className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-semibold disabled:opacity-50">
              {submittingShipment ? 'Saving...' : 'Confirm Delivery'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default SellerOrders;
