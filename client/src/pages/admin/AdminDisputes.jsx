import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Sparkles,
  Scale,
} from 'lucide-react';
import api from '../../store/api/axios.js';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import toast from 'react-hot-toast';

const AdminDisputes = () => {
  const [disputes, setDisputes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('all');

  // Adjudication modal state
  const [adjudicatingDispute, setAdjudicatingDispute] = useState(null);
  const [selectedResolution, setSelectedResolution] = useState('buyer');
  const [resolving, setResolving] = useState(false);

  const fetchDisputes = useCallback(() => {
    api
      .get('/disputes')
      .then(({ data }) => setDisputes(data.data?.disputes || []))
      .catch(() => setDisputes([]))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchDisputes();
  }, [fetchDisputes]);

  const openAdjudicationModal = (dispute, resolution) => {
    setAdjudicatingDispute(dispute);
    setSelectedResolution(resolution);
  };

  const handleConfirmResolution = async () => {
    if (!adjudicatingDispute) return;
    setResolving(true);
    try {
      await api.patch(`/disputes/${adjudicatingDispute._id}/resolve`, {
        resolution: selectedResolution,
      });
      toast.success(
        selectedResolution === 'buyer'
          ? 'Dispute resolved: Buyer refunded in full.'
          : 'Dispute resolved: Escrow funds disbursed to seller.'
      );
      setAdjudicatingDispute(null);
      fetchDisputes();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to record dispute resolution.');
    } finally {
      setResolving(false);
    }
  };

  const filteredDisputes = disputes.filter((d) => {
    if (statusFilter === 'all') return true;
    return d.status === statusFilter;
  });

  if (loading) return <Loader text="Loading arbitration dispute registry..." fullPage={true} />;

  return (
    <div className="space-y-6">

      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-red-600" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Administrative Adjudication
          </span>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          Escrow Dispute Queue
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Evaluate contested claims, inspect Gemini AI risk assessments, and rule on capital disbursement.
        </p>
      </div>

      {/* Status Filter Tabs */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
        <div className="flex items-center gap-1.5">
          {['all', 'open', 'resolved'].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize font-mono transition ${
                statusFilter === s
                  ? 'bg-slate-900 text-white shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
              }`}
            >
              {s === 'all' ? 'All Disputes' : `${s} Claims`}
            </button>
          ))}
          <span className="ml-auto text-xs font-mono text-slate-400">
            {filteredDisputes.length} cases
          </span>
        </div>
      </div>

      {/* Dispute Cards */}
      {filteredDisputes.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-2xs">
          <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-900">Zero Pending Disputes</h3>
          <p className="text-xs text-slate-500 mt-1">
            All escrow transactions are currently proceeding normally or have completed settlement.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredDisputes.map((d) => {
            const risk = d.aiRiskScore || 0;
            const isHighRisk = risk >= 60;
            const isMediumRisk = risk >= 30 && risk < 60;

            const riskBadge = isHighRisk
              ? 'bg-red-50 text-red-800 border-red-200'
              : isMediumRisk
              ? 'bg-amber-50 text-amber-800 border-amber-200'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200';

            return (
              <div
                key={d._id}
                className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-3 border-b border-slate-100">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-wider ${
                        d.status === 'open' ? 'bg-red-50 text-red-700 border-red-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      }`}>
                        {d.status}
                      </span>
                      <span className="text-[10px] font-mono text-slate-400">
                        CASE REF: #{d._id.slice(-8).toUpperCase()}
                      </span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 tracking-tight">
                      {d.reason}
                    </h3>
                  </div>

                  {/* AI Risk Score Pill */}
                  <div className={`px-3 py-1.5 rounded-xl border flex items-center gap-2 font-mono text-xs ${riskBadge}`}>
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Gemini AI Risk: <strong>{risk}/100</strong></span>
                  </div>
                </div>

                {/* Dispute Claim Text */}
                <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-xl text-xs text-slate-700 leading-relaxed">
                  <strong className="block text-slate-900 font-semibold mb-1">Claimant Statement:</strong>
                  {d.description}
                </div>

                {/* Bilateral Parties & Adjudication Controls */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
                  <div className="flex items-center gap-4 text-xs font-mono text-slate-500">
                    <span>
                      Claimant: <strong className="text-slate-800">{d.raisedBy?.name || 'Buyer'}</strong>
                    </span>
                    <span>·</span>
                    <span>
                      Respondent: <strong className="text-slate-800">{d.against?.name || 'Seller'}</strong>
                    </span>
                  </div>

                  {d.status === 'open' && (
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => openAdjudicationModal(d, 'buyer')}
                        className="px-4 py-2 bg-blue-600 text-white rounded-xl text-xs font-semibold hover:bg-blue-700 transition shadow-xs flex items-center gap-1.5"
                      >
                        <Scale className="w-3.5 h-3.5" /> Rule Favor Buyer (Refund)
                      </button>

                      <button
                        type="button"
                        onClick={() => openAdjudicationModal(d, 'seller')}
                        className="px-4 py-2 bg-emerald-600 text-white rounded-xl text-xs font-semibold hover:bg-emerald-700 transition shadow-xs flex items-center gap-1.5"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" /> Rule Favor Seller (Disburse)
                      </button>
                    </div>
                  )}

                  {d.status !== 'open' && (
                    <span className="text-xs font-mono text-slate-400">
                      Settlement Finalized on Ledger
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── MODAL: CONFIRM ADJUDICATION ── */}
      <Modal
        isOpen={!!adjudicatingDispute}
        onClose={() => !resolving && setAdjudicatingDispute(null)}
        title="Execute Dispute Adjudication"
        subtitle={`Case #${adjudicatingDispute?._id.slice(-8).toUpperCase()}`}
      >
        <div className="space-y-4">
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-2">
            <p className="text-slate-700 leading-relaxed">
              You are about to issue an immutable administrative settlement ruling favoring the{' '}
              <strong className="uppercase font-mono text-slate-900">{selectedResolution}</strong>.
            </p>
            <p className="text-[11px] text-slate-500">
              {selectedResolution === 'buyer'
                ? '• 100% of escrow funds will be refunded back to the buyer wallet and product inventory restored.'
                : '• Escrow funds (minus the 2% protocol fee) will be immediately released to the seller wallet.'}
            </p>
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setAdjudicatingDispute(null)}
              disabled={resolving}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              onClick={handleConfirmResolution}
              disabled={resolving}
              className={`px-5 py-2 text-white rounded-xl text-xs font-semibold transition disabled:opacity-50 ${
                selectedResolution === 'buyer' ? 'bg-blue-600 hover:bg-blue-700' : 'bg-emerald-600 hover:bg-emerald-700'
              }`}
            >
              {resolving ? 'Executing Settlement...' : `Confirm Ruling (${selectedResolution.toUpperCase()})`}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default AdminDisputes;
