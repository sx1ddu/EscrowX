import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ShoppingBag, Search, ArrowRight, ChevronRight } from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';
import Loader from '../../components/common/Loader.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

const statusTabs = [
  { key: 'all', label: 'All Orders' },
  { key: 'pending', label: 'Awaiting Payment' },
  { key: 'funded', label: 'In Escrow' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'released', label: 'Settled' },
  { key: 'disputed', label: 'Disputes' },
  { key: 'refunded', label: 'Refunded' },
];

const OrdersPage = () => {
  const [activeTab, setActiveTab] = useState('all');
  const [search, setSearch] = useState('');
  const [cursorStack, setCursorStack] = useState([]);
  const currentCursor = cursorStack[cursorStack.length - 1];

  const queryParams = {
    role: 'buyer',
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

  const filteredOrders = orders.filter((order) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      order.product?.title?.toLowerCase().includes(q) ||
      order._id?.toLowerCase().includes(q) ||
      order.seller?.name?.toLowerCase().includes(q)
    );
  });

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-trust-600" />
            <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
              Buyer Order Registry
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Purchases & Escrows
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitor transaction milestones, verify deliveries, and manage release of escrow funds.
          </p>
        </div>

        <Link
          to="/"
          className="inline-flex items-center justify-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs self-start sm:self-auto"
        >
          Explore Marketplace <ArrowRight className="w-3.5 h-3.5" />
        </Link>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar">
            {statusTabs.map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => {
                  setActiveTab(tab.key);
                  setCursorStack([]);
                }}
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
              placeholder="Search order ID, product, seller..."
              className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600"
            />
          </div>
        </div>
      </div>

      {isLoading ? (
        <Loader text="Fetching your orders..." />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title="No orders found"
          description="No orders match the selected escrow status filter."
          action={
            <Link
              to="/"
              className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition"
            >
              Browse Marketplace
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => (
            <Link
              key={order._id}
              to={`/orders/${order._id}`}
              className="block bg-white border border-slate-200 rounded-2xl p-4 hover:border-slate-300 hover:shadow-ledger-sm transition"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5 min-w-0">
                  <div className="w-14 h-14 rounded-xl bg-slate-100 border border-slate-200 overflow-hidden flex-shrink-0">
                    <img
                      src={order.product?.images?.[0]?.url || '/placeholder.png'}
                      alt={order.product?.title || 'Product'}
                      className="w-full h-full object-cover"
                      onError={(e) => {
                        e.currentTarget.src = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=200&auto=format&fit=crop&q=60';
                      }}
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 truncate">
                      {order.product?.title || 'Escrow Order'}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                      #{order._id?.slice(-8)} · Seller: {order.seller?.name || 'Verified Merchant'}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-1">
                      Created {formatDateTime(order.createdAt)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between sm:justify-end gap-4">
                  <div className="text-right">
                    <p className="text-sm font-extrabold text-slate-900 font-mono tabular-nums">
                      {formatPaise(order.amountInPaise)}
                    </p>
                    <div className="mt-1">
                      <EscrowBadge status={order.escrowStatus} size="xs" />
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-slate-400 flex-shrink-0" />
                </div>
              </div>
            </Link>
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
    </div>
  );
};

export default OrdersPage;
