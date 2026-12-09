import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, ShieldBan, ShieldCheck } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';

const AdminUsers = () => {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [cursorStack, setCursorStack] = useState([]);
  const [banTarget, setBanTarget] = useState(null);
  const [banReason, setBanReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const queryParams = {
    limit: 20,
    ...(search.trim() ? { search: search.trim() } : {}),
    ...(roleFilter ? { role: roleFilter } : {}),
    ...(currentCursor ? { cursor: currentCursor } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.admin.users(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.ADMIN.USERS, { params: queryParams });
      return res?.data || res;
    },
  });

  const users = data?.users || [];
  const nextCursor = data?.nextCursor || null;

  const handleBanSubmit = async (e) => {
    e.preventDefault();
    if (!banTarget) return;
    if (banReason.trim().length < 5) {
      toast.error('Please enter a reason of at least 5 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await api.patch(ENDPOINTS.ADMIN.BAN_USER(banTarget._id), {
        banned: !banTarget.isBanned,
        reason: banReason.trim(),
      });
      toast.success(banTarget.isBanned ? 'User unbanned.' : 'User banned and active sessions revoked.');
      setBanTarget(null);
      setBanReason('');
      await qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
          Account Governance
        </span>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          User Directory
        </h1>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setCursorStack([]);
            }}
            placeholder="Search by name or email..."
            className="w-full pl-8 pr-3 py-2 border border-slate-200 rounded-xl text-xs bg-slate-50"
          />
        </div>
        <select
          value={roleFilter}
          onChange={(e) => {
            setRoleFilter(e.target.value);
            setCursorStack([]);
          }}
          className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-slate-50"
        >
          <option value="">All Roles</option>
          <option value="buyer">Buyers</option>
          <option value="seller">Sellers</option>
          <option value="admin">Admins</option>
        </select>
      </div>

      {isLoading ? (
        <Loader text="Loading users..." />
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          {users.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">No users found.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {users.map((u) => (
                <div key={u._id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-slate-900">{u.name}</span>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10px] font-mono uppercase">
                        {u.role}
                      </span>
                      {u.isBanned && (
                        <span className="px-2 py-0.5 rounded bg-red-100 text-red-700 text-[10px] font-mono uppercase font-semibold">
                          Banned
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] font-mono text-slate-500 mt-0.5">{u.email}</p>
                  </div>

                  {u.role !== 'admin' && (
                    <button
                      type="button"
                      onClick={() => {
                        setBanTarget(u);
                        setBanReason('');
                      }}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                        u.isBanned
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                          : 'border-red-200 bg-red-50 text-red-700 hover:bg-red-100'
                      }`}
                    >
                      {u.isBanned ? <ShieldCheck className="w-3.5 h-3.5" /> : <ShieldBan className="w-3.5 h-3.5" />}
                      {u.isBanned ? 'Restore Access' : 'Ban Account'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <PaginationBar
            hasPrev={cursorStack.length > 0}
            hasNext={Boolean(nextCursor)}
            count={users.length}
            onPrev={() => setCursorStack((s) => s.slice(0, -1))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(banTarget)}
        onClose={() => !submitting && setBanTarget(null)}
        title={banTarget?.isBanned ? `Restore ${banTarget?.name}` : `Ban ${banTarget?.name}`}
        subtitle="Provide an audit-logged justification (minimum 5 characters)."
      >
        <form onSubmit={handleBanSubmit} className="space-y-4">
          <textarea
            rows={3}
            required
            minLength={5}
            value={banReason}
            onChange={(e) => setBanReason(e.target.value)}
            placeholder="Reason for moderation decision..."
            className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
          />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setBanTarget(null)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold">
              {submitting ? 'Updating...' : 'Confirm'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminUsers;
