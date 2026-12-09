import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Sparkles, CheckCircle2, Play } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';

const AdminDisputes = () => {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [cursorStack, setCursorStack] = useState([]);
  const [resolving, setResolving] = useState(null);
  const [resolution, setResolution] = useState('buyer');
  const [adminNotes, setAdminNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const queryParams = {
    limit: 20,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(currentCursor ? { cursor: currentCursor } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.disputes.list(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.DISPUTES.LIST, { params: queryParams });
      return res?.data || res;
    },
  });

  const disputes = data?.disputes || data?.items || [];
  const nextCursor = data?.nextCursor || null;

  const handleStartReview = async (id) => {
    try {
      await api.post(ENDPOINTS.ADMIN.DISPUTE_START_REVIEW(id), {});
      toast.success('Dispute moved to under_review.');
      await qc.invalidateQueries({ queryKey: queryKeys.disputes.all });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not start review.');
    }
  };

  const handleResolveSubmit = async (e) => {
    e.preventDefault();
    if (!resolving) return;
    if (adminNotes.trim().length < 10) {
      toast.error('Admin notes must be at least 10 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await api.patch(ENDPOINTS.DISPUTES.RESOLVE(resolving._id), {
        resolution,
        adminNotes: adminNotes.trim(),
      });
      toast.success(`Dispute resolved in favor of ${resolution}.`);
      setResolving(null);
      setAdminNotes('');
      await qc.invalidateQueries({ queryKey: queryKeys.disputes.all });
      await qc.invalidateQueries({ queryKey: queryKeys.admin.stats });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Resolution failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
            Arbitration Desk
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Dispute Arbitration
          </h1>
          <p className="text-xs text-slate-500">
            AI risk summaries are purely advisory; only explicit admin resolution authorizes fund settlement.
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
          <option value="">All Disputes</option>
          <option value="open">Open</option>
          <option value="under_review">Under Review</option>
          <option value="resolved_buyer">Resolved Buyer</option>
          <option value="resolved_seller">Resolved Seller</option>
        </select>
      </div>

      {isLoading ? (
        <Loader text="Loading disputes..." />
      ) : disputes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          <AlertTriangle className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          No disputes found under this filter.
        </div>
      ) : (
        <div className="space-y-4">
          {disputes.map((d) => (
            <div key={d._id} className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-red-50 text-red-800 border border-red-200 text-[10px] font-mono uppercase font-semibold">
                      {d.status}
                    </span>
                    <span className="text-xs font-mono text-slate-500">Reason: {d.reason}</span>
                    {d.order?._id && (
                      <Link to={`/orders/${d.order._id}`} className="text-xs font-mono text-trust-600 underline">
                        Order #{String(d.order._id).slice(-8)} ({formatPaise(d.order.amountInPaise)})
                      </Link>
                    )}
                  </div>
                  <p className="text-xs text-slate-700 mt-2">{d.description}</p>
                  <p className="text-[11px] font-mono text-slate-400 mt-1">
                    Raised by: {d.raisedBy?.name || 'Participant'} · {formatDateTime(d.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-2 flex-shrink-0">
                  {d.status === 'open' && (
                    <button
                      type="button"
                      onClick={() => handleStartReview(d._id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <Play className="w-3.5 h-3.5" /> Start Review
                    </button>
                  )}
                  {(d.status === 'open' || d.status === 'under_review') && (
                    <button
                      type="button"
                      onClick={() => {
                        setResolving(d);
                        setResolution('buyer');
                        setAdminNotes('');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-trust-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Arbitrate
                    </button>
                  )}
                </div>
              </div>

              {d.aiAssessment && (
                <div className="p-3 rounded-xl bg-trust-50/50 border border-trust-200 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold text-trust-900">
                    <Sparkles className="w-3.5 h-3.5 text-trust-600" />
                    AI Risk Advisory (Non-Binding)
                    {d.aiAssessment.riskScore !== undefined && (
                      <span className="ml-auto font-mono text-[11px]">Score: {d.aiAssessment.riskScore}/100</span>
                    )}
                  </div>
                  <p className="text-trust-900/80">{d.aiAssessment.summary || d.aiAssessment.recommendation}</p>
                </div>
              )}

              {d.adminNotes && (
                <p className="text-xs font-mono bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-slate-700">
                  Decision Note: {d.adminNotes}
                </p>
              )}
            </div>
          ))}

          <PaginationBar
            hasPrev={cursorStack.length > 0}
            hasNext={Boolean(nextCursor)}
            count={disputes.length}
            onPrev={() => setCursorStack((s) => s.slice(0, -1))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(resolving)}
        onClose={() => !submitting && setResolving(null)}
        title="Arbitrate Escrow Dispute"
        subtitle="Human-authorized financial decision (posts refund obligation or seller release)"
      >
        <form onSubmit={handleResolveSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Final Resolution</label>
            <select
              value={resolution}
              onChange={(e) => setResolution(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
            >
              <option value="buyer">Resolve for Buyer (Refund Escrow)</option>
              <option value="seller">Resolve for Seller (Release Escrow)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Admin Notes (min 10 characters)</label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="Document evidence reviewed and reasoning for audit trail..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setResolving(null)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold">
              {submitting ? 'Settling...' : 'Execute Resolution'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminDisputes;
