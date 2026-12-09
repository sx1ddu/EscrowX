import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, CheckCircle2, RotateCcw } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';

const AdminRefunds = () => {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [cursorStack, setCursorStack] = useState([]);
  const [settlingRefund, setSettlingRefund] = useState(null);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const queryParams = {
    limit: 20,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(currentCursor ? { cursor: currentCursor } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.admin.refunds(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.ADMIN.REFUNDS, { params: queryParams });
      return res?.data || res;
    },
  });

  const refunds = data?.items || data?.refunds || [];
  const nextCursor = data?.nextCursor || null;

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'refunds'] });

  const handleRetry = async (id) => {
    try {
      await api.post(ENDPOINTS.ADMIN.REFUND_RETRY(id), {});
      toast.success('Refund re-queued for gateway execution.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Retry failed.');
    }
  };

  const handleManualSettle = async (e) => {
    e.preventDefault();
    if (!settlingRefund) return;
    if (reference.trim().length < 4) {
      toast.error('External reference must be at least 4 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await api.post(ENDPOINTS.ADMIN.REFUND_MANUAL_SETTLE(settlingRefund._id), {
        reference: reference.trim(),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      toast.success('Refund marked manually settled and ledger updated.');
      setSettlingRefund(null);
      setReference('');
      setNote('');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Manual settle failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
            Buyer Refund Operations
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Refunds Queue
          </h1>
          <p className="text-xs text-slate-500">
            Track refund obligations separated from Razorpay gateway settlement and recover failed attempts.
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setCursorStack([]);
          }}
          className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white"
        >
          <option value="">All Refunds</option>
          <option value="pending">Pending</option>
          <option value="processing">Processing</option>
          <option value="processed">Processed</option>
          <option value="failed">Failed</option>
          <option value="manual_settled">Manual Settled</option>
        </select>
      </div>

      {isLoading ? (
        <Loader text="Loading refunds queue..." />
      ) : refunds.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          <RefreshCw className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          No refunds matching filter.
        </div>
      ) : (
        <div className="space-y-3">
          {refunds.map((rf) => (
            <div key={rf._id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 text-[10px] font-mono uppercase font-semibold">
                    {rf.status}
                  </span>
                  <span className="text-xs font-mono font-bold text-slate-900">
                    {formatPaise(rf.amountInPaise)}
                  </span>
                  <span className="text-xs text-slate-500">· Reason: {rf.reason}</span>
                </div>
                <p className="text-[11px] font-mono text-slate-500">
                  Order #{String(rf.order?._id || rf.order).slice(-8)} · Buyer: {rf.buyer?.name || rf.buyer?.email || String(rf.buyer).slice(-6)} · {formatDateTime(rf.createdAt)}
                </p>
                {rf.failureReason && (
                  <p className="text-[11px] text-red-600 font-mono">Error: {rf.failureReason}</p>
                )}
              </div>

              <div className="flex items-center gap-2">
                {rf.status === 'failed' && (
                  <button
                    type="button"
                    onClick={() => handleRetry(rf._id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Retry Gateway
                  </button>
                )}
                {['pending', 'failed'].includes(rf.status) && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettlingRefund(rf);
                      setReference('');
                      setNote('');
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Manual Settle
                  </button>
                )}
              </div>
            </div>
          ))}

          <PaginationBar
            hasPrev={cursorStack.length > 0}
            hasNext={Boolean(nextCursor)}
            count={refunds.length}
            onPrev={() => setCursorStack((s) => s.slice(0, -1))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(settlingRefund)}
        onClose={() => !submitting && setSettlingRefund(null)}
        title="Manual Refund Settlement"
        subtitle={`Amount: ${formatPaise(settlingRefund?.amountInPaise)}`}
      >
        <form onSubmit={handleManualSettle} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              Bank / Gateway Settlement Reference (min 4 chars)
            </label>
            <input
              type="text"
              required
              minLength={4}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="rfnd_manual_or_utr"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Audit Note (optional)</label>
            <textarea
              rows={2}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setSettlingRefund(null)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold">
              {submitting ? 'Settling...' : 'Confirm Manual Settlement'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminRefunds;
