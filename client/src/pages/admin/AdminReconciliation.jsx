import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Scale, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatDateTime } from '../../utils/dates.js';
import Loader from '../../components/common/Loader.jsx';

const AdminReconciliation = () => {
  const qc = useQueryClient();
  const [accountKey, setAccountKey] = useState('');
  const [rebuilding, setRebuilding] = useState(false);

  const { data: report, isLoading, isFetching, refetch } = useQuery({
    queryKey: queryKeys.admin.reconciliation,
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.ADMIN.RECONCILIATION);
      return data?.data?.report || data?.report;
    },
  });

  const handleRebuild = async (e) => {
    e.preventDefault();
    if (!accountKey.trim()) return;
    setRebuilding(true);
    try {
      const { data } = await api.post(ENDPOINTS.ADMIN.REBUILD_PROJECTION, {
        accountKey: accountKey.trim(),
      });
      toast.success(`Projection rebuilt for ${data?.data?.accountKey || accountKey}`);
      setAccountKey('');
      qc.invalidateQueries({ queryKey: queryKeys.admin.reconciliation });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to rebuild projection.');
    } finally {
      setRebuilding(false);
    }
  };

  if (isLoading) return <Loader text="Running ledger reconciliation invariants..." fullPage={true} />;

  const checks = report?.checks || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
            Financial Integrity
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Double-Entry Reconciliation (R1–R9)
          </h1>
          <p className="text-xs text-slate-500">
            Last run: {formatDateTime(report?.ranAt)} · Overall status:{' '}
            <strong className={report?.ok ? 'text-emerald-700' : 'text-red-700'}>
              {report?.ok ? 'ALL INVARIANTS PASS' : 'DISCREPANCY DETECTED'}
            </strong>
          </p>
        </div>

        <button
          type="button"
          disabled={isFetching}
          onClick={() => refetch()}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 disabled:opacity-50"
        >
          <RefreshCw className={`w-4 h-4 ${isFetching ? 'animate-spin' : ''}`} />
          Re-run Checks
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {checks.map((chk) => (
          <div
            key={chk.id}
            className={`border rounded-2xl p-4 space-y-2 ${
              chk.ok ? 'bg-white border-slate-200' : 'bg-red-50 border-red-300'
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                {chk.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-600" />
                )}
                <span className="text-xs font-bold text-slate-900">
                  {chk.id}: {chk.name}
                </span>
              </div>
              <span
                className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded font-semibold ${
                  chk.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-100 text-red-800'
                }`}
              >
                {chk.ok ? 'PASS' : `${chk.mismatches?.length || 1} mismatch`}
              </span>
            </div>

            {!chk.ok && chk.mismatches?.length > 0 && (
              <pre className="text-[10px] font-mono bg-white p-2 rounded border border-red-200 overflow-x-auto">
                {JSON.stringify(chk.mismatches.slice(0, 5), null, 2)}
              </pre>
            )}
          </div>
        ))}
      </div>

      {/* Rebuild User Projection Form */}
      <form onSubmit={handleRebuild} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Scale className="w-4 h-4 text-trust-600" />
          <h2 className="text-sm font-bold text-slate-900">Rebuild Account Projection</h2>
        </div>
        <p className="text-xs text-slate-500">
          Recomputes the cached balance of a seller account from the immutable journal. Only seller
          accounts are projected: <code>liability:seller_available:&lt;sellerId&gt;</code> or{' '}
          <code>liability:seller_payout_reserved:&lt;sellerId&gt;</code>.
        </p>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={accountKey}
            onChange={(e) => setAccountKey(e.target.value)}
            placeholder="liability:seller_available:<sellerId>"
            className="flex-1 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
          />
          <button
            type="submit"
            disabled={rebuilding || !accountKey.trim()}
            className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold disabled:opacity-50"
          >
            {rebuilding ? 'Rebuilding...' : 'Rebuild Projection'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default AdminReconciliation;
