import { NavLink } from 'react-router-dom';
import { useSelector } from 'react-redux';
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Wallet,
  Users,
  AlertTriangle,
  PlusCircle,
  ShieldAlert,
  Banknote,
  RefreshCw,
  Scale,
  FileSearch,
} from 'lucide-react';

const sellerLinks = [
  { to: '/seller', icon: LayoutDashboard, label: 'Overview', desc: 'Performance & alerts' },
  { to: '/seller/orders', icon: ShoppingCart, label: 'Orders Received', desc: 'Fulfilment pipeline' },
  { to: '/seller/listings', icon: Package, label: 'My Listings', desc: 'Active & paused items' },
  { to: '/seller/listings/new', icon: PlusCircle, label: 'Create Listing', desc: 'Publish to catalog' },
  { to: '/seller/wallet', icon: Wallet, label: 'Escrow Wallet', desc: 'Balances & bank payouts' },
];

const adminLinks = [
  { to: '/admin', icon: LayoutDashboard, label: 'Admin Metrics', desc: 'System statistics' },
  { to: '/admin/users', icon: Users, label: 'User Directory', desc: 'Account statuses & bans' },
  { to: '/admin/disputes', icon: AlertTriangle, label: 'Dispute Arbitration', desc: 'Claims & AI scores' },
  { to: '/admin/payouts', icon: Banknote, label: 'Payout Queue', desc: 'Approvals & settlement' },
  { to: '/admin/refunds', icon: RefreshCw, label: 'Refunds Queue', desc: 'Retry & manual settle' },
  { to: '/admin/reconciliation', icon: Scale, label: 'Reconciliation', desc: 'Ledger & projections' },
  { to: '/admin/audit-logs', icon: FileSearch, label: 'Audit Logs', desc: 'Immutable admin trail' },
  { to: '/admin/products', icon: Package, label: 'Catalog Governance', desc: 'Moderation & takedowns' },
];

const Sidebar = () => {
  const { user } = useSelector((state) => state.session);
  const isAdmin = user?.role === 'admin';
  const links = isAdmin ? adminLinks : sellerLinks;

  return (
    <aside className="w-64 bg-white border-r border-slate-200 min-h-[calc(100vh-4rem)] p-4 flex flex-col justify-between hidden md:flex">
      <div className="space-y-6">
        {/* Workspace Identity Tag */}
        <div className="px-3 py-2.5 bg-slate-50 border border-slate-200/80 rounded-xl">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
              {isAdmin ? 'System Workspace' : 'Merchant Workspace'}
            </span>
            <span
              className={`text-[10px] font-semibold px-1.5 py-0.5 rounded uppercase font-mono ${
                isAdmin ? 'bg-red-100 text-red-700' : 'bg-trust-100 text-trust-700'
              }`}
            >
              {user?.role}
            </span>
          </div>
          <p className="text-xs font-semibold text-slate-800 mt-1 truncate">
            {user?.name}
          </p>
        </div>

        {/* Navigation Section */}
        <div className="space-y-1">
          <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-400 font-mono mb-2">
            Navigation
          </p>
          <nav className="flex flex-col gap-1">
            {links.map(({ to, icon: Icon, label, desc }) => (
              <NavLink
                key={to}
                to={to}
                end
                className={({ isActive }) =>
                  `flex items-start gap-3 px-3 py-2.5 rounded-xl text-xs transition duration-150 group ${
                    isActive
                      ? 'bg-slate-900 text-white shadow-xs font-semibold'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon className={`w-4 h-4 mt-0.5 flex-shrink-0 ${isActive ? 'text-trust-300' : 'text-slate-400 group-hover:text-slate-600'}`} />
                    <div className="flex flex-col min-w-0">
                      <span className="truncate">{label}</span>
                      <span className={`text-[10px] truncate ${isActive ? 'text-slate-400' : 'text-slate-400'}`}>
                        {desc}
                      </span>
                    </div>
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>
      </div>

      {/* Escrow Assurance Micro-card */}
      <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1.5">
        <div className="flex items-center gap-1.5 text-slate-800 font-semibold text-[11px]">
          <ShieldAlert className="w-3.5 h-3.5 text-trust-600" />
          Escrow Protection Active
        </div>
        <p className="text-[11px] text-slate-500 leading-snug">
          All orders are backed by cryptographic payment locks and isolated settlement.
        </p>
      </div>
    </aside>
  );
};

export default Sidebar;
