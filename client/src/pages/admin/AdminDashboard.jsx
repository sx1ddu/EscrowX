import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Users,
  Package,
  ShoppingCart,
  AlertTriangle,
  Banknote,
  RefreshCw,
  Scale,
  FileSearch,
  TrendingUp,
} from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import Loader from '../../components/common/Loader.jsx';

const AdminDashboard = () => {
  const { data: stats, isLoading } = useQuery({
    queryKey: queryKeys.admin.stats,
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.ADMIN.STATS);
      return data?.data || data;
    },
  });

  if (isLoading) return <Loader text="Loading admin metrics..." fullPage={true} />;

  const s = stats || {};

  return (
    <div className="space-y-8">
      <div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
          System Governance
        </span>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          Admin Metrics & Control Center
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Double-entry platform accounting, dispute arbitration, payout approvals, and ledger reconciliation.
        </p>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Settled GMV (Released Orders)</span>
            <TrendingUp className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-2">
            {formatPaise(s.gmvInPaise || 0)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Gross released volume across settled escrows</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Platform Revenue (2% Fees)</span>
            <Banknote className="w-4 h-4 text-trust-600" />
          </div>
          <p className="text-2xl font-extrabold text-trust-700 font-mono tabular-nums mt-2">
            {formatPaise(s.platformFeesInPaise || 0)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Credited in `revenue:platform_fees` ledger account</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Open Disputes</span>
            <AlertTriangle className="w-4 h-4 text-red-600" />
          </div>
          <p className="text-2xl font-extrabold text-red-700 font-mono mt-2">{s.disputes ?? 0}</p>
          <Link to="/admin/disputes" className="text-[11px] text-red-600 font-semibold mt-1 inline-block">
            Arbitrate open disputes →
          </Link>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Registered Users</span>
            <Users className="w-4 h-4 text-slate-500" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono mt-2">{s.users ?? 0}</p>
          <Link to="/admin/users" className="text-[11px] text-trust-600 font-semibold mt-1 inline-block">
            User directory →
          </Link>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Active Products</span>
            <Package className="w-4 h-4 text-slate-500" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono mt-2">{s.products ?? 0}</p>
          <Link to="/admin/products" className="text-[11px] text-trust-600 font-semibold mt-1 inline-block">
            Catalog moderation →
          </Link>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Total Orders</span>
            <ShoppingCart className="w-4 h-4 text-slate-500" />
          </div>
          <p className="text-2xl font-extrabold text-slate-900 font-mono mt-2">{s.orders ?? 0}</p>
        </div>
      </div>

      {/* Financial Operations Quick Links */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/admin/payouts" className="bg-white border border-slate-200 rounded-2xl p-4 hover:border-slate-300 transition space-y-1.5">
          <Banknote className="w-5 h-5 text-trust-600" />
          <p className="text-xs font-bold text-slate-900">Payout Queue</p>
          <p className="text-[11px] text-slate-500">Approve & record manual UTR bank transfers.</p>
        </Link>
        <Link to="/admin/refunds" className="bg-white border border-slate-200 rounded-2xl p-4 hover:border-slate-300 transition space-y-1.5">
          <RefreshCw className="w-5 h-5 text-purple-600" />
          <p className="text-xs font-bold text-slate-900">Refunds Queue</p>
          <p className="text-[11px] text-slate-500">Retry failed refunds or record manual settlements.</p>
        </Link>
        <Link to="/admin/reconciliation" className="bg-white border border-slate-200 rounded-2xl p-4 hover:border-slate-300 transition space-y-1.5">
          <Scale className="w-5 h-5 text-emerald-600" />
          <p className="text-xs font-bold text-slate-900">Reconciliation</p>
          <p className="text-[11px] text-slate-500">Verify R1–R9 ledger invariants & projections.</p>
        </Link>
        <Link to="/admin/audit-logs" className="bg-white border border-slate-200 rounded-2xl p-4 hover:border-slate-300 transition space-y-1.5">
          <FileSearch className="w-5 h-5 text-slate-700" />
          <p className="text-xs font-bold text-slate-900">Audit Logs</p>
          <p className="text-[11px] text-slate-500">Inspect immutable financial & security actions.</p>
        </Link>
      </div>
    </div>
  );
};

export default AdminDashboard;
