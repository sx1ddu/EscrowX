import { useEffect, useState } from 'react';
import { Search, Ban, CheckCircle2 } from 'lucide-react';
import api from '../../store/api/axios.js';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import toast from 'react-hot-toast';

const AdminUsers = () => {
  const [users, setUsers] = useState([]);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  // Ban confirmation modal
  const [pendingUser, setPendingUser] = useState(null);
  const [updatingBan, setUpdatingBan] = useState(false);

  useEffect(() => {
    api
      .get('/admin/users')
      .then(({ data }) => setUsers(data.data?.users || []))
      .catch(() => setUsers([]))
      .finally(() => setLoading(false));
  }, []);

  const confirmToggleBan = async () => {
    if (!pendingUser) return;
    setUpdatingBan(true);
    const { _id, isBanned } = pendingUser;

    try {
      await api.patch(`/admin/users/${_id}/ban`, { isBanned: !isBanned });
      setUsers((prev) =>
        prev.map((x) => (x._id === _id ? { ...x, isBanned: !isBanned } : x))
      );
      toast.success(isBanned ? 'User unbanned successfully.' : 'User account banned.');
      setPendingUser(null);
    } catch {
      toast.error('Failed to update user ban state.');
    } finally {
      setUpdatingBan(false);
    }
  };

  const filtered = users.filter((u) => {
    const matchesSearch =
      !search.trim() ||
      u.name?.toLowerCase().includes(search.toLowerCase()) ||
      u.email?.toLowerCase().includes(search.toLowerCase());

    const matchesRole = roleFilter === 'all' || u.role === roleFilter;
    return matchesSearch && matchesRole;
  });

  if (loading) return <Loader text="Loading registered user registry..." fullPage={true} />;

  return (
    <div className="space-y-6">

      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-red-600" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Administrative Governance
          </span>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          User Directory & Governance
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Inspect user accounts, verify identity statuses, and enforce platform compliance.
        </p>
      </div>

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">

          {/* Role Filters */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 sm:pb-0 custom-scrollbar">
            {['all', 'buyer', 'seller', 'admin'].map((role) => (
              <button
                key={role}
                type="button"
                onClick={() => setRoleFilter(role)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize font-mono transition ${
                  roleFilter === role
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {role === 'all' ? 'All Roles' : `${role}s`}
              </button>
            ))}
          </div>

          {/* Search Input */}
          <div className="relative min-w-[240px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by name or email..."
              className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600 transition"
            />
          </div>
        </div>
      </div>

      {/* Users Table */}
      <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                <th className="py-3.5 px-4 sm:px-6">User Identity</th>
                <th className="py-3.5 px-4">Contact Email</th>
                <th className="py-3.5 px-4">Role</th>
                <th className="py-3.5 px-4">Account Status</th>
                <th className="py-3.5 px-4 sm:px-6 text-right">Moderation Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-12 text-center text-slate-400 text-xs">
                    No users located matching the specified criteria.
                  </td>
                </tr>
              ) : (
                filtered.map((u) => {
                  const roleBadge = {
                    admin: 'bg-red-50 text-red-800 border-red-200',
                    seller: 'bg-trust-50 text-trust-800 border-trust-200',
                    buyer: 'bg-slate-100 text-slate-700 border-slate-200',
                  }[u.role] || 'bg-slate-100 text-slate-700 border-slate-200';

                  return (
                    <tr key={u._id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4 sm:px-6">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-lg bg-slate-900 text-white font-bold flex items-center justify-center text-xs flex-shrink-0">
                            {u.name?.[0]?.toUpperCase() || 'U'}
                          </div>
                          <div>
                            <span className="font-bold text-slate-900 block">{u.name}</span>
                            <span className="text-[10px] font-mono text-slate-400">ID: {u._id.slice(-8)}</span>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-600">
                        {u.email}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-wider ${roleBadge}`}>
                          {u.role}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 font-mono">
                        {u.isBanned ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-red-700 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-red-600" /> Banned
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-semibold">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Active
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 sm:px-6 text-right">
                        {u.role !== 'admin' ? (
                          <button
                            type="button"
                            onClick={() => setPendingUser(u)}
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-lg transition ${
                              u.isBanned
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 border border-emerald-200'
                                : 'bg-red-50 text-red-700 hover:bg-red-100 border border-red-200'
                            }`}
                          >
                            {u.isBanned ? (
                              <>
                                <CheckCircle2 className="w-3.5 h-3.5" /> Lift Ban
                              </>
                            ) : (
                              <>
                                <Ban className="w-3.5 h-3.5" /> Suspend
                              </>
                            )}
                          </button>
                        ) : (
                          <span className="text-[11px] font-mono text-slate-400">Superuser</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── MODAL: CONFIRM BAN TOGGLE ── */}
      <Modal
        isOpen={!!pendingUser}
        onClose={() => !updatingBan && setPendingUser(null)}
        title={pendingUser?.isBanned ? 'Lift Account Suspension' : 'Confirm Account Suspension'}
        subtitle={`User: ${pendingUser?.name} (${pendingUser?.email})`}
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            {pendingUser?.isBanned
              ? 'Lifting this suspension will restore the user’s ability to log in, interact with active orders, and post listings.'
              : 'Suspending this account will immediately revoke access and prevent the user from creating new listings or orders. Active escrow orders remain protected under administrative arbitration.'}
          </p>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setPendingUser(null)}
              disabled={updatingBan}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmToggleBan}
              disabled={updatingBan}
              className={`px-5 py-2 text-white rounded-xl text-xs font-semibold transition disabled:opacity-50 ${
                pendingUser?.isBanned ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
              }`}
            >
              {updatingBan
                ? 'Updating Status...'
                : pendingUser?.isBanned
                ? 'Confirm Lift Ban'
                : 'Confirm Ban Account'}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default AdminUsers;
