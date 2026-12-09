import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileSearch } from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatDateTime } from '../../utils/dates.js';
import Loader from '../../components/common/Loader.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';

const AdminAuditLog = () => {
  const [actionFilter, setActionFilter] = useState('');
  const [targetTypeFilter, setTargetTypeFilter] = useState('');
  const [cursorStack, setCursorStack] = useState([]);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const queryParams = {
    limit: 25,
    ...(actionFilter.trim() ? { action: actionFilter.trim() } : {}),
    ...(targetTypeFilter ? { targetType: targetTypeFilter } : {}),
    ...(currentCursor ? { cursor: currentCursor } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.admin.auditLogs(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.ADMIN.AUDIT_LOGS, { params: queryParams });
      return res?.data || res;
    },
  });

  const logs = data?.items || [];
  const nextCursor = data?.nextCursor || null;

  return (
    <div className="space-y-6">
      <div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
          Security & Compliance
        </span>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          Immutable Audit Logs
        </h1>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={actionFilter}
          onChange={(e) => {
            setActionFilter(e.target.value);
            setCursorStack([]);
          }}
          placeholder="Filter by action (e.g. PAYOUT_COMPLETED, USER_BANNED)..."
          className="flex-1 px-3 py-2 border border-slate-200 rounded-xl text-xs font-mono bg-slate-50"
        />
        <select
          value={targetTypeFilter}
          onChange={(e) => {
            setTargetTypeFilter(e.target.value);
            setCursorStack([]);
          }}
          className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-slate-50"
        >
          <option value="">All Target Types</option>
          <option value="order">Order</option>
          <option value="payout">Payout</option>
          <option value="refund">Refund</option>
          <option value="dispute">Dispute</option>
          <option value="user">User</option>
          <option value="journal">Journal</option>
        </select>
      </div>

      {isLoading ? (
        <Loader text="Loading audit logs..." />
      ) : logs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          <FileSearch className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          No audit logs matching filter.
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          <div className="divide-y divide-slate-100">
            {logs.map((log) => (
              <div key={log._id} className="py-3 space-y-1 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="px-2 py-0.5 rounded bg-slate-900 text-white font-mono text-[10px] font-semibold">
                      {log.action}
                    </span>
                    <span className="font-mono text-slate-600">
                      {log.target?.type}:{String(log.target?.id || '').slice(-10)}
                    </span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">
                    {formatDateTime(log.createdAt)}
                  </span>
                </div>
                <p className="text-[11px] font-mono text-slate-500">
                  Actor: {log.actor?.kind} ({log.actor?.role || log.actor?.job || 'system'}) · RequestId: {log.requestId || 'n/a'}
                </p>
              </div>
            ))}
          </div>

          <PaginationBar
            hasPrev={cursorStack.length > 0}
            hasNext={Boolean(nextCursor)}
            count={logs.length}
            onPrev={() => setCursorStack((s) => s.slice(0, -1))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}
    </div>
  );
};

export default AdminAuditLog;
