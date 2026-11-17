import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Package,
  ShoppingCart,
  AlertTriangle,
  TrendingUp,
  DollarSign,
  ArrowRight,
} from 'lucide-react';
import {
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import api from '../../store/api/axios.js';
import Loader from '../../components/common/Loader.jsx';

const COLORS = ['#0F172A', '#4F46E5', '#D97706', '#DC2626'];

const AdminDashboard = () => {
  const [stats, setStats] = useState({
    users: 0,
    products: 0,
    orders: 0,
    disputes: 0,
    revenue: 0,
    platformFee: 0,
  });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const fetchStats = async () => {
      try {
        const res = await api.get('/admin/stats');
        const data = res.data.data || {};
        setStats({
          users: data.users || 0,
          products: data.products || 0,
          orders: data.orders || 0,
          disputes: data.disputes || 0,
          revenue: data.revenue || 0,
          platformFee: data.platformFee || 0,
        });
      } catch (error) {
        console.error('Admin Dashboard Error:', error);
      } finally {
        setLoading(false);
      }
    };

    fetchStats();
  }, []);

  if (loading) return <Loader text="Loading administrative operational metrics..." fullPage={true} />;

  const disputeRate = stats.orders > 0 ? ((stats.disputes / stats.orders) * 100).toFixed(1) : '0.0';
  const aov = stats.orders > 0 ? Math.round(stats.revenue / stats.orders) : 0;

  const distributionData = [
    { name: 'Users', value: stats.users },
    { name: 'Products', value: stats.products },
    { name: 'Orders', value: stats.orders },
    { name: 'Disputes', value: stats.disputes },
  ].filter((d) => d.value > 0);

  const cards = [
    {
      icon: DollarSign,
      label: 'Gross Platform GMV',
      value: `₹${stats.revenue.toLocaleString('en-IN')}`,
      desc: 'All-time captured escrow volume',
      color: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    },
    {
      icon: TrendingUp,
      label: 'Collected Protocol Fees (2%)',
      value: `₹${stats.platformFee.toLocaleString('en-IN')}`,
      desc: 'Platform revenue from settled orders',
      color: 'bg-trust-50 text-trust-700 border-trust-200',
    },
    {
      icon: ShoppingCart,
      label: 'Total Escrow Orders',
      value: stats.orders,
      desc: `Avg. Transaction: ₹${aov.toLocaleString('en-IN')}`,
      color: 'bg-slate-100 text-slate-800 border-slate-300',
    },
    {
      icon: AlertTriangle,
      label: 'Dispute Cases',
      value: stats.disputes,
      desc: `${disputeRate}% Dispute rate vs total volume`,
      color: stats.disputes > 0 ? 'bg-red-50 text-red-800 border-red-200' : 'bg-slate-50 text-slate-600 border-slate-200',
    },
    {
      icon: Users,
      label: 'Total Registered Users',
      value: stats.users,
      desc: 'Buyers & verified merchants',
      color: 'bg-slate-50 text-slate-700 border-slate-200',
    },
    {
      icon: Package,
      label: 'Active Listings',
      value: stats.products,
      desc: 'Catalog items in rotation',
      color: 'bg-slate-50 text-slate-700 border-slate-200',
    },
  ];

  return (
    <div className="space-y-8">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-red-600" />
            <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
              Operational Workspace
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Admin System Metrics
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            System overview, escrow liquidity metrics, and dispute arbitration pipeline.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <Link
            to="/admin/disputes"
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-semibold hover:bg-red-700 transition shadow-xs"
          >
            <AlertTriangle className="w-3.5 h-3.5" /> Open Dispute Queue ({stats.disputes})
          </Link>
        </div>
      </div>

      {/* Key Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cards.map(({ icon: Icon, label, value, desc, color }) => (
          <div
            key={label}
            className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs flex flex-col justify-between"
          >
            <div>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold">
                  {label}
                </span>
                <div className={`w-8 h-8 rounded-lg border flex items-center justify-center ${color}`}>
                  <Icon className="w-4 h-4" />
                </div>
              </div>
              <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-3">
                {value}
              </p>
            </div>
            <p className="text-[11px] text-slate-500 mt-2 pt-2 border-t border-slate-100 font-mono">
              {desc}
            </p>
          </div>
        ))}
      </div>

      {/* Operational Visualizations */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">

        {/* Platform Entities Breakdown */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
            Platform Entity Distribution
          </h3>

          <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={distributionData}
                  cx="50%"
                  cy="50%"
                  innerRadius={50}
                  outerRadius={80}
                  paddingAngle={4}
                  dataKey="value"
                  label={({ name, value }) => `${name}: ${value}`}
                >
                  {distributionData.map((entry, index) => (
                    <Cell key={index} fill={COLORS[index % COLORS.length]} />
                  ))}
                </Pie>
                <Tooltip
                  formatter={(value, name) => [value, name]}
                  contentStyle={{ backgroundColor: '#0F172A', color: '#fff', borderRadius: '8px', fontSize: '12px' }}
                />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Operational Quick Control Panel */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4 flex flex-col justify-between">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Administrative Control Centers
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Direct access to system moderation and dispute adjudication workspaces.
            </p>
          </div>

          <div className="space-y-3">
            <Link
              to="/admin/disputes"
              className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-300 transition group"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-red-100 text-red-700 flex items-center justify-center">
                  <AlertTriangle className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 group-hover:text-red-700 transition">
                    Dispute Arbitration Workspace
                  </h4>
                  <p className="text-[11px] text-slate-500">Adjudicate contested claims with Gemini AI risk assistance.</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 transition" />
            </Link>

            <Link
              to="/admin/users"
              className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-300 transition group"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                  <Users className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 group-hover:text-trust-700 transition">
                    User Accounts & Status Governance
                  </h4>
                  <p className="text-[11px] text-slate-500">Inspect user profiles, audit activity, and manage account bans.</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 transition" />
            </Link>

            <Link
              to="/admin/products"
              className="flex items-center justify-between p-3.5 rounded-xl border border-slate-200 bg-slate-50/50 hover:bg-slate-50 hover:border-slate-300 transition group"
            >
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-trust-100 text-trust-700 flex items-center justify-center">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-900 group-hover:text-trust-700 transition">
                    Catalog Governance & Takedowns
                  </h4>
                  <p className="text-[11px] text-slate-500">Moderate active marketplace listings and enforce compliance.</p>
                </div>
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-slate-700 transition" />
            </Link>
          </div>

          <div className="pt-2 text-[11px] font-mono text-slate-400 flex items-center justify-between border-t border-slate-100">
            <span>Escrow State Machine: Enforced</span>
            <span>Redis Payment Lock: Active</span>
          </div>
        </div>

      </div>

    </div>
  );
};

export default AdminDashboard;
