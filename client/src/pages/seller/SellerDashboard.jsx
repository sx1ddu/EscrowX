import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  Wallet,
  TrendingUp,
  Plus,
  ArrowRight,
  Star,
  Truck,
  Package,
  Building2,
  Lock,
} from 'lucide-react';
import api from '../../store/api/axios.js';
import Loader from '../../components/common/Loader.jsx';
import EscrowBadge from '../../components/common/EscrowBadge.jsx';

const SellerDashboard = () => {
  const { user } = useSelector((s) => s.auth);
  const [wallet, setWallet] = useState({ balance: 0, pendingPayouts: 0, totalWithdrawn: 0 });
  const [orders, setOrders] = useState([]);
  const [totalOrders, setTotalOrders] = useState(0);
  const [listingsCount, setListingsCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const fetchDashboard = useCallback(async () => {
    try {
      const [ordersRes, walletRes, listingsRes] = await Promise.all([
        api.get('/orders/my?role=seller&limit=10'),
        api.get('/payments/wallet'),
        api.get('/products?seller=me&limit=1'),
      ]);

      setOrders(ordersRes.data.data.orders || []);
      setTotalOrders(ordersRes.data.data.total || 0);
      setWallet(walletRes.data.data.wallet || { balance: 0, pendingPayouts: 0, totalWithdrawn: 0 });
      setListingsCount(listingsRes.data.data.total || 0);
    } catch (err) {
      console.error('Failed to load seller dashboard data:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchDashboard();
  }, [fetchDashboard]);

  useEffect(() => {
    const handleOrderStatus = (event) => {
      const { status } = event.detail || {};
      if (status) fetchDashboard();
    };

    window.addEventListener('escrowx:order-status', handleOrderStatus);
    return () => window.removeEventListener('escrowx:order-status', handleOrderStatus);
  }, [fetchDashboard]);

  if (loading) return <Loader text="Assembling seller overview..." fullPage={true} />;

  // Precise calculations based on real backend orders
  const ordersToFulfill = orders.filter((o) => o.escrowStatus === 'funded');
  const activeEscrowAmount = orders
    .filter((o) => o.escrowStatus === 'funded' || o.escrowStatus === 'delivered')
    .reduce((acc, o) => acc + (o.sellerAmount || Math.round(o.amount * 0.98)), 0);

  return (
    <div className="space-y-8">

      {/* ── 1. HEADER & QUICK ACTION ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-trust-600" />
            <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
              Merchant Workspace
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Seller Overview
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Track capital locked in escrow, pending shipments, and verified wallet disbursements.
          </p>
        </div>

        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <Link
            to="/seller/wallet"
            className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition shadow-2xs"
          >
            <Building2 className="w-3.5 h-3.5 text-slate-500" /> Withdraw to Bank
          </Link>
          <Link
            to="/seller/listings/new"
            className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs"
          >
            <Plus className="w-3.5 h-3.5" /> Add New Listing
          </Link>
        </div>
      </div>

      {/* ── 2. ALERT BANNER: ORDERS REQUIRING SHIPMENT ── */}
      {ordersToFulfill.length > 0 && (
        <div className="p-4 sm:p-5 bg-blue-50 border-2 border-blue-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xs">
          <div className="flex items-start gap-3">
            <Truck className="w-5 h-5 text-blue-700 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="text-xs font-bold text-blue-900 uppercase tracking-wider">
                Action Required: {ordersToFulfill.length} Order{ordersToFulfill.length > 1 ? 's' : ''} Funded & Awaiting Fulfilment
              </h3>
              <p className="text-xs text-blue-800/80 mt-0.5">
                Buyer payment is captured in escrow. Please ship the items and mark as delivered to begin the 7-day settlement window.
              </p>
            </div>
          </div>
          <Link
            to="/seller/orders"
            className="px-4 py-2 bg-blue-700 text-white rounded-xl text-xs font-semibold hover:bg-blue-800 transition whitespace-nowrap self-start sm:self-auto"
          >
            Fulfil Orders →
          </Link>
        </div>
      )}

      {/* ── 3. FOUR AUDIT FINANCIAL STATS CARDS ── */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">

        {/* Available Wallet Balance */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                Available to Withdraw
              </span>
              <div className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center justify-center text-emerald-700">
                <Wallet className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-3">
              ₹{(wallet.balance || 0).toLocaleString('en-IN')}
            </p>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-100 flex items-center justify-between font-mono">
            <span>Settled funds</span>
            <Link to="/seller/wallet" className="text-trust-600 hover:underline">Withdraw</Link>
          </p>
        </div>

        {/* Active Escrow Hold */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                Active Escrow Custody
              </span>
              <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
                <Lock className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-3">
              ₹{activeEscrowAmount.toLocaleString('en-IN')}
            </p>
          </div>
          <p className="text-[11px] text-amber-700 mt-2 pt-2 border-t border-slate-100 font-mono">
            Held until delivery inspection
          </p>
        </div>

        {/* Completed Disbursed Volume */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                Total Disbursed to Bank
              </span>
              <div className="w-8 h-8 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-700">
                <TrendingUp className="w-4 h-4" />
              </div>
            </div>
            <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-3">
              ₹{(wallet.totalWithdrawn || 0).toLocaleString('en-IN')}
            </p>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-100 font-mono">
            Historical bank payouts
          </p>
        </div>

        {/* Merchant Trust Rating */}
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                Merchant Reputation
              </span>
              <div className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 flex items-center justify-center text-amber-700">
                <Star className="w-4 h-4 fill-amber-400" />
              </div>
            </div>
            <div className="flex items-baseline gap-2 mt-3">
              <span className="text-2xl font-extrabold text-slate-900 font-mono">
                {user?.rating?.average ? Number(user.rating.average).toFixed(1) : '0.0'}
              </span>
              <span className="text-xs text-slate-400 font-mono">/ 5.0</span>
            </div>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-100 font-mono">
            Based on {user?.rating?.count || 0} reviews ({user?.totalSales || 0} sales)
          </p>
        </div>

      </div>

      {/* ── 4. QUICK WORKSPACE SUMMARY (REAL STATS) ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold block">
              Active Listings
            </span>
            <span className="text-xl font-bold text-slate-900 font-mono">{listingsCount}</span>
          </div>
          <Link
            to="/seller/listings"
            className="text-xs text-trust-600 hover:text-trust-800 font-semibold flex items-center gap-1"
          >
            Manage <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold block">
              Total Order Volume
            </span>
            <span className="text-xl font-bold text-slate-900 font-mono">{totalOrders}</span>
          </div>
          <Link
            to="/seller/orders"
            className="text-xs text-trust-600 hover:text-trust-800 font-semibold flex items-center gap-1"
          >
            All Orders <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl flex items-center justify-between">
          <div>
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold block">
              Pending Bank Transfers
            </span>
            <span className="text-xl font-bold text-slate-900 font-mono">
              ₹{(wallet.pendingPayouts || 0).toLocaleString('en-IN')}
            </span>
          </div>
          <Link
            to="/seller/wallet"
            className="text-xs text-trust-600 hover:text-trust-800 font-semibold flex items-center gap-1"
          >
            Ledger <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* ── 5. RECENT SALES & ESCROWS TABLE ── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Recent Sales Pipeline
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Latest orders placed by buyers awaiting dispatch or release.
            </p>
          </div>
          <Link
            to="/seller/orders"
            className="text-xs text-trust-600 hover:text-trust-800 font-semibold flex items-center gap-1"
          >
            View all orders <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>

        {orders.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            No orders received yet. Once a buyer purchases your listing, escrow details will appear here.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {orders.slice(0, 5).map((order) => {
              const product = order.product || {};
              const buyer = order.buyer || {};
              const price = Number(order.amount || 0);
              const sellerYield = order.sellerAmount || Math.round(price * 0.98);

              return (
                <Link
                  key={order._id}
                  to={`/orders/${order._id}`}
                  className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50 rounded-xl px-2 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={product.images?.[0]?.url || '/placeholder.png'}
                      alt=""
                      className="w-11 h-11 rounded-lg object-cover bg-slate-100 flex-shrink-0 border border-slate-200"
                    />
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">{product.title || 'Product'}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        Buyer: {buyer.name || 'Anonymous'} · {new Date(order.createdAt).toLocaleDateString('en-IN')}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between sm:justify-end gap-4 text-xs font-mono">
                    <div className="text-left sm:text-right">
                      <span className="text-[10px] text-slate-400 uppercase block">Seller Net</span>
                      <span className="font-bold text-slate-900 tabular-nums">₹{sellerYield.toLocaleString('en-IN')}</span>
                    </div>
                    <EscrowBadge status={order.escrowStatus} size="sm" />
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </div>

    </div>
  );
};

export default SellerDashboard;
