import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  ShoppingBag,
  Search,
  ArrowRight,
  ChevronRight,
} from 'lucide-react';
import { fetchMyOrders } from '../../store/slices/order.slice.js';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';
import Loader from '../../components/common/Loader.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

const statusTabs = [
  { key: 'all', label: 'All Orders' },
  { key: 'pending', label: 'Awaiting Payment' },
  { key: 'funded', label: 'In Escrow' },
  { key: 'delivered', label: 'Delivered' },
  { key: 'released', label: 'Settled' },
  { key: 'disputed', label: 'Disputes' },
];

const OrdersPage = () => {
  const dispatch = useDispatch();
  const { orders, loading } = useSelector((s) => s.orders);
  const [activeTab, setActiveTab] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    dispatch(fetchMyOrders({ role: 'buyer', limit: 50 }));
  }, [dispatch]);

  const filteredOrders = orders.filter((order) => {
    const matchesTab = activeTab === 'all' || order.escrowStatus === activeTab;
    const matchesSearch =
      !search.trim() ||
      order.product?.title?.toLowerCase().includes(search.toLowerCase()) ||
      order._id?.toLowerCase().includes(search.toLowerCase()) ||
      order.seller?.name?.toLowerCase().includes(search.toLowerCase());
    return matchesTab && matchesSearch;
  });

  return (
    <div className="max-w-5xl mx-auto space-y-6">

      {/* Header */}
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

      {/* Filter Tabs & Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3 shadow-2xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">

          {/* Status Tabs */}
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

          {/* Search Input */}
          <div className="relative min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by title, ID, or seller..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600 transition"
            />
          </div>
        </div>
      </div>

      {/* Orders List */}
      {loading ? (
        <Loader text="Retrieving buyer order ledger..." />
      ) : filteredOrders.length === 0 ? (
        <EmptyState
          icon={ShoppingBag}
          title={search ? 'No matching orders found' : 'No purchase orders yet'}
          description={
            search
              ? 'No orders match your filter and search criteria.'
              : 'When you purchase items via EscrowX, your escrow milestones and delivery tracking will appear here.'
          }
          action={
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition"
            >
              Browse Marketplace
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredOrders.map((order) => {
            const product = order.product || {};
            const seller = order.seller || {};
            const img = product.images?.[0]?.url || '/placeholder.png';
            const price = Number(order.amount || 0);

            return (
              <Link
                key={order._id}
                to={`/orders/${order._id}`}
                className="group flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 hover:border-slate-300 hover:shadow-ledger-sm transition duration-150"
              >
                {/* Product Thumbnail & Metadata */}
                <div className="flex items-center gap-4 min-w-0">
                  <div className="w-16 h-16 rounded-xl bg-slate-100 border border-slate-200/80 overflow-hidden flex-shrink-0">
                    <img
                      src={img}
                      alt={product.title || 'Product'}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                    />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono font-semibold text-slate-400">
                        REF: #{order._id.slice(-8).toUpperCase()}
                      </span>
                      <span className="text-slate-300">·</span>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {new Date(order.createdAt).toLocaleDateString('en-IN', {
                          day: 'numeric',
                          month: 'short',
                          year: 'numeric',
                        })}
                      </span>
                    </div>

                    <h3 className="font-bold text-slate-900 text-sm truncate group-hover:text-trust-700 transition-colors mt-0.5">
                      {product.title || 'Untitled Item'}
                    </h3>

                    <p className="text-xs text-slate-500 mt-0.5">
                      Merchant: <strong className="text-slate-700">{seller.name || 'Verified Merchant'}</strong>
                    </p>
                  </div>
                </div>

                {/* Status Badge & Financial Amount */}
                <div className="flex sm:flex-col items-center sm:items-end justify-between sm:justify-center border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100 gap-2 flex-shrink-0">
                  <div className="text-left sm:text-right">
                    <span className="text-[10px] text-slate-400 uppercase font-mono tracking-wider block font-medium">
                      Escrow Amount
                    </span>
                    <p className="text-base font-extrabold text-slate-900 font-mono tabular-nums leading-tight">
                      ₹{price.toLocaleString('en-IN')}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <EscrowBadge status={order.escrowStatus} size="sm" />
                    <ChevronRight className="w-4 h-4 text-slate-400 group-hover:text-slate-600 transition hidden sm:block" />
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      )}

    </div>
  );
};

export default OrdersPage;
