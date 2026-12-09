import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useQuery } from '@tanstack/react-query';
import { Wallet, Plus, ArrowRight, Star, Package, Building2, Lock } from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import Loader from '../../components/common/Loader.jsx';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';

const SellerDashboard = () => {
  const { user } = useSelector((s) => s.session);

  const walletQuery = useQuery({
    queryKey: queryKeys.wallet.summary,
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.PAYMENTS.WALLET);
      return data?.data?.wallet || { availableInPaise: 0, reservedInPaise: 0, inEscrowInPaise: 0 };
    },
  });

  const ordersQuery = useQuery({
    queryKey: queryKeys.orders.list({ role: 'seller', limit: 10 }),
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.ORDERS.MY, { params: { role: 'seller', limit: 10 } });
      return data?.data || {};
    },
  });

  const listingsQuery = useQuery({
    queryKey: queryKeys.products.myListings({ seller: 'me', limit: 1 }),
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.PRODUCTS.LIST, { params: { seller: 'me', limit: 1 } });
      return data?.data || {};
    },
  });

  if (walletQuery.isLoading || ordersQuery.isLoading) {
    return <Loader text="Assembling seller overview..." fullPage={true} />;
  }

  const wallet = walletQuery.data || { availableInPaise: 0, reservedInPaise: 0, inEscrowInPaise: 0 };
  const orders = ordersQuery.data?.orders || ordersQuery.data?.items || [];
  const listingsCount = listingsQuery.data?.total || 0;
  const ordersToFulfill = orders.filter((o) => o.escrowStatus === 'funded');

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Merchant Workspace
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Seller Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track escrow-held orders, available ledger balances, and pending shipments.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/seller/wallet"
            className="inline-flex items-center gap-2 px-4 py-2 border border-slate-200 bg-white text-slate-800 rounded-xl text-xs font-semibold hover:bg-slate-50"
          >
            <Building2 className="w-3.5 h-3.5" /> Withdraw Funds
          </Link>
          <Link
            to="/seller/listings/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700"
          >
            <Plus className="w-3.5 h-3.5" /> New Listing
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono uppercase text-[10px] font-bold">Available Wallet</span>
            <Wallet className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-2">
            {formatPaise(wallet.availableInPaise)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            Reserved for payout: {formatPaise(wallet.reservedInPaise)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono uppercase text-[10px] font-bold">Locked in Escrow</span>
            <Lock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-2">
            {formatPaise(wallet.inEscrowInPaise)}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">
            {ordersToFulfill.length} awaiting dispatch
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono uppercase text-[10px] font-bold">Active Catalog</span>
            <Package className="w-4 h-4 text-trust-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono mt-2">{listingsCount}</p>
          <Link to="/seller/listings" className="text-[11px] text-trust-600 font-semibold mt-1 inline-block">
            Manage listings →
          </Link>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span className="font-mono uppercase text-[10px] font-bold">Seller Rating</span>
            <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono mt-2">
            {user?.rating?.average ? Number(user.rating.average).toFixed(1) : '0.0'}
          </p>
          <p className="text-[11px] text-slate-400 mt-1">{user?.rating?.count || 0} buyer reviews</p>
        </div>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">Recent Seller Orders</h2>
          <Link to="/seller/orders" className="inline-flex items-center gap-1 text-xs font-semibold text-trust-600">
            View all <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {orders.length === 0 ? (
          <p className="text-xs text-slate-500 py-4">No orders received yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {orders.slice(0, 6).map((o) => (
              <Link
                key={o._id}
                to={`/orders/${o._id}`}
                className="py-3 flex items-center justify-between gap-4 hover:bg-slate-50/70 px-2 rounded-lg transition"
              >
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 truncate">{o.product?.title || 'Order'}</p>
                  <p className="text-[11px] font-mono text-slate-400">#{o._id?.slice(-8)} · {o.buyer?.name || 'Buyer'}</p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-mono font-bold text-slate-900">{formatPaise(o.sellerAmountInPaise)}</span>
                  <EscrowBadge status={o.escrowStatus} size="xs" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export default SellerDashboard;
