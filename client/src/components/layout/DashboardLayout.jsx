import { Outlet, NavLink } from 'react-router-dom';
import { useSelector } from 'react-redux';
import Sidebar from './Sidebar.jsx';
import Navbar from './Navbar.jsx';
import Footer from './Footer.jsx';
import {
  LayoutDashboard,
  Package,
  ShoppingCart,
  Wallet,
  Users,
  AlertTriangle,
  PlusCircle,
} from 'lucide-react';

const DashboardLayout = () => {
  const { user } = useSelector((s) => s.session);
  const isAdmin = user?.role === 'admin';

  const mobileLinks = isAdmin
    ? [
        { to: '/admin', icon: LayoutDashboard, label: 'Stats' },
        { to: '/admin/users', icon: Users, label: 'Users' },
        { to: '/admin/disputes', icon: AlertTriangle, label: 'Disputes' },
        { to: '/admin/payouts', icon: Wallet, label: 'Payouts' },
        { to: '/admin/refunds', icon: ShoppingCart, label: 'Refunds' },
        { to: '/admin/reconciliation', icon: LayoutDashboard, label: 'Recon' },
        { to: '/admin/audit-logs', icon: Package, label: 'Audit' },
        { to: '/admin/products', icon: Package, label: 'Products' },
      ]
    : [
        { to: '/seller', icon: LayoutDashboard, label: 'Overview' },
        { to: '/seller/orders', icon: ShoppingCart, label: 'Orders' },
        { to: '/seller/listings', icon: Package, label: 'Listings' },
        { to: '/seller/listings/new', icon: PlusCircle, label: 'New' },
        { to: '/seller/wallet', icon: Wallet, label: 'Wallet' },
      ];

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      <Navbar />

      {/* Mobile Top Sub-nav Bar */}
      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 overflow-x-auto flex items-center gap-2 custom-scrollbar">
        {mobileLinks.map(({ to, icon: Icon, label }) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              `flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs whitespace-nowrap transition ${
                isActive
                  ? 'bg-slate-900 text-white font-semibold'
                  : 'bg-slate-100 text-slate-600 hover:text-slate-900'
              }`
            }
          >
            <Icon className="w-3.5 h-3.5" />
            {label}
          </NavLink>
        ))}
      </div>

      <div className="flex flex-1 max-w-7xl w-full mx-auto">
        <Sidebar />
        <main className="flex-1 p-4 sm:p-6 lg:p-8 overflow-y-auto">
          <Outlet />
        </main>
      </div>

      <Footer />
    </div>
  );
};

export default DashboardLayout;
