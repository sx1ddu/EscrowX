import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Banknote, CheckCircle2, Eye, Play, XCircle, AlertTriangle } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';

const AdminPayouts = () => {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [cursorStack, setCursorStack] = useState([]);
  const [revealedBank, setRevealedBank] = useState(null);
  const [actionModal, setActionModal] = useState(null); // { type: 'complete'|'fail'|'reject', payout }
  const [bankRef, setBankRef] = useState('');
  const [reasonOrNote, setReasonOrNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const queryParams = {
    limit: 20,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(currentCursor ? { cursor: currentCursor } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.admin.payouts(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.ADMIN.PAYOUTS, { params: queryParams });
      return res?.data || res;
    },
  });

  const payouts = data?.items || data?.payouts || [];
  const nextCursor = data?.nextCursor || null;

  const refresh = () => qc.invalidateQueries({ queryKey: ['admin', 'payouts'] });

  const handleApprove = async (id) => {
    try {
      await api.post(ENDPOINTS.ADMIN.PAYOUT_APPROVE(id), {});
      toast.success('Payout moved to processing.');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Approval failed.');
    }
  };

  const handleRevealBank = async (id) => {
    try {
      const { data: res } = await api.get(ENDPOINTS.ADMIN.PAYOUT_BANK(id));
      setRevealedBank({ id, details: res?.data?.bankDetails });
      toast.success('Bank details decrypted (action logged to AuditLog).');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to decrypt bank details.');
    }
  };

  const handleActionSubmit = async (e) => {
    e.preventDefault();
    if (!actionModal) return;
    setSubmitting(true);
    try {
      const { type, payout } = actionModal;
      if (type === 'complete') {
        await api.post(ENDPOINTS.ADMIN.PAYOUT_COMPLETE(payout._id), {
          bankReference: bankRef.trim(),
          ...(reasonOrNote.trim() ? { note: reasonOrNote.trim() } : {}),
        });
        toast.success('Payout completed with UTR reference.');
      } else if (type === 'fail') {
        await api.post(ENDPOINTS.ADMIN.PAYOUT_FAIL(payout._id), {
          failureReason: reasonOrNote.trim(),
        });
        toast.success('Payout marked failed and funds returned to seller available balance.');
      } else if (type === 'reject') {
        await api.post(ENDPOINTS.ADMIN.PAYOUT_REJECT(payout._id), {
          reason: reasonOrNote.trim(),
        });
        toast.success('Payout rejected and reserved balance restored.');
      }
      setActionModal(null);
      setBankRef('');
      setReasonOrNote('');
      refresh();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Action failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
            Treasury Operations
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Seller Payout Queue
          </h1>
          <p className="text-xs text-slate-500">
            Manual NEFT/IMPS disbursement workflow. Viewing unmasked bank numbers generates an audit record.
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
          <option value="">All Payouts</option>
          <option value="requested">Requested</option>
          <option value="processing">Processing</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {revealedBank && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="font-mono text-amber-950">
            <strong>Decrypted Bank Account (Audited):</strong> {revealedBank.details?.holderName} ·{' '}
            {revealedBank.details?.accountNumber} · IFSC {revealedBank.details?.ifsc}
            {revealedBank.details?.bankName ? ` · ${revealedBank.details.bankName}` : ''}
          </div>
          <button
            type="button"
            onClick={() => setRevealedBank(null)}
            className="text-xs font-semibold text-amber-900 underline self-start sm:self-auto"
          >
            Hide
          </button>
        </div>
      )}

      {isLoading ? (
        <Loader text="Loading payout queue..." />
      ) : payouts.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center text-xs text-slate-500">
          <Banknote className="w-8 h-8 text-slate-300 mx-auto mb-2" />
          No payout requests found.
        </div>
      ) : (
        <div className="space-y-3">
          {payouts.map((p) => (
            <div key={p._id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px] font-mono uppercase font-semibold">
                    {p.status}
                  </span>
                  <span className="text-xs font-bold text-slate-900">
                    {p.seller?.name || 'Seller'} ({p.seller?.email || ''})
                  </span>
                </div>
                <p className="text-[11px] font-mono text-slate-500">
                  Amount: <strong className="text-slate-900">{formatPaise(p.amountInPaise)}</strong> ·{' '}
                  {p.bankAccount?.holderName} · {p.bankAccount?.ifsc} · ****{p.bankAccount?.accountNumberLast4}
                </p>
                <p className="text-[11px] font-mono text-slate-400">
                  Requested: {formatDateTime(p.requestedAt || p.createdAt)}
                  {p.bankReference ? ` · UTR: ${p.bankReference}` : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(p.status === 'requested' || p.status === 'processing') && (
                  <button
                    type="button"
                    onClick={() => handleRevealBank(p._id)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="w-3.5 h-3.5" /> Decrypt Bank
                  </button>
                )}

                {p.status === 'requested' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleApprove(p._id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700"
                    >
                      <Play className="w-3.5 h-3.5" /> Approve
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionModal({ type: 'reject', payout: p });
                        setReasonOrNote('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Reject
                    </button>
                  </>
                )}

                {p.status === 'processing' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setActionModal({ type: 'complete', payout: p });
                        setBankRef('');
                        setReasonOrNote('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" /> Complete UTR
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setActionModal({ type: 'fail', payout: p });
                        setReasonOrNote('');
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-800 text-xs font-semibold"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" /> Mark Failed
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}

          <PaginationBar
            hasPrev={cursorStack.length > 0}
            hasNext={Boolean(nextCursor)}
            count={payouts.length}
            onPrev={() => setCursorStack((s) => s.slice(0, -1))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}

      <Modal
        isOpen={Boolean(actionModal)}
        onClose={() => !submitting && setActionModal(null)}
        title={
          actionModal?.type === 'complete'
            ? 'Complete Payout Settlement'
            : actionModal?.type === 'fail'
            ? 'Mark Payout Failed'
            : 'Reject Payout Request'
        }
        subtitle={`Amount: ${formatPaise(actionModal?.payout?.amountInPaise)}`}
      >
        <form onSubmit={handleActionSubmit} className="space-y-4">
          {actionModal?.type === 'complete' && (
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Bank UTR / Reference (6–40 alphanumeric chars)
              </label>
              <input
                type="text"
                required
                pattern="[A-Za-z0-9]{6,40}"
                value={bankRef}
                onChange={(e) => setBankRef(e.target.value)}
                placeholder="UTR1234567890"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-slate-50"
              />
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">
              {actionModal?.type === 'complete'
                ? 'Internal Note (optional)'
                : 'Reason (minimum 10 characters)'}
            </label>
            <textarea
              rows={3}
              required={actionModal?.type !== 'complete'}
              minLength={actionModal?.type !== 'complete' ? 10 : undefined}
              value={reasonOrNote}
              onChange={(e) => setReasonOrNote(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setActionModal(null)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold">
              {submitting ? 'Submitting...' : 'Confirm'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default AdminPayouts;
