import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownLeft, ArrowUpRight, Building2, FileText, XCircle } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import MoneyInput from '../../components/finance/MoneyInput.jsx';
import Modal from '../../components/common/Modal.jsx';
import Loader from '../../components/common/Loader.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';

const PAYOUT_STATUS_BADGE = {
  requested: 'bg-amber-50 text-amber-800 border-amber-200',
  processing: 'bg-blue-50 text-blue-800 border-blue-200',
  completed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  failed: 'bg-red-50 text-red-800 border-red-200',
  cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
};

const WalletPage = () => {
  const qc = useQueryClient();
  const [stmtCursorStack, setStmtCursorStack] = useState([]);
  const [payoutCursorStack, setPayoutCursorStack] = useState([]);

  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  const [amountText, setAmountText] = useState('');
  const [amountInPaise, setAmountInPaise] = useState(null);
  const [holderName, setHolderName] = useState('');
  const [ifsc, setIfsc] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccount, setConfirmAccount] = useState('');
  const [bankName, setBankName] = useState('');

  const stmtCursor = stmtCursorStack[stmtCursorStack.length - 1];
  const payoutCursor = payoutCursorStack[payoutCursorStack.length - 1];

  const walletQuery = useQuery({
    queryKey: queryKeys.wallet.summary,
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.PAYMENTS.WALLET);
      return data?.data?.wallet || { availableInPaise: 0, reservedInPaise: 0, inEscrowInPaise: 0 };
    },
  });

  const statementQuery = useQuery({
    queryKey: [...queryKeys.wallet.statement, stmtCursor || 'first'],
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.PAYMENTS.TRANSACTIONS, {
        params: { limit: 20, ...(stmtCursor ? { cursor: stmtCursor } : {}) },
      });
      return data?.data || {};
    },
  });

  const payoutsQuery = useQuery({
    queryKey: [...queryKeys.wallet.payouts, payoutCursor || 'first'],
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.PAYMENTS.PAYOUTS, {
        params: { limit: 20, ...(payoutCursor ? { cursor: payoutCursor } : {}) },
      });
      return data?.data || {};
    },
  });

  if (walletQuery.isLoading) return <Loader text="Loading double-entry wallet ledger..." fullPage={true} />;

  const wallet = walletQuery.data || { availableInPaise: 0, reservedInPaise: 0, inEscrowInPaise: 0 };
  const statementItems = statementQuery.data?.items || [];
  const nextStmtCursor = statementQuery.data?.nextCursor || null;
  const payouts = payoutsQuery.data?.payouts || payoutsQuery.data?.items || [];
  const nextPayoutCursor = payoutsQuery.data?.nextCursor || null;

  const openModal = () => {
    setIdempotencyKey(crypto.randomUUID());
    setShowWithdrawModal(true);
  };

  const handleWithdrawSubmit = async (e) => {
    e.preventDefault();
    if (!amountInPaise || amountInPaise < 10000) {
      toast.error('Minimum payout request is ₹100.00.');
      return;
    }
    if (amountInPaise > wallet.availableInPaise) {
      toast.error('Amount exceeds your available balance.');
      return;
    }
    if (!/^[A-Za-z .']{2,100}$/.test(holderName.trim())) {
      toast.error('Account holder name must be 2–100 alphabetic characters.');
      return;
    }
    if (!/^[A-Za-z]{4}0[A-Za-z0-9]{6}$/.test(ifsc.trim())) {
      toast.error('Please enter a valid 11-character IFSC (e.g. HDFC0001234).');
      return;
    }
    if (!/^\d{9,18}$/.test(accountNumber.trim()) || accountNumber.trim() !== confirmAccount.trim()) {
      toast.error('Account numbers must match and be 9–18 digits.');
      return;
    }

    setSubmitting(true);
    try {
      await api.post(
        ENDPOINTS.PAYMENTS.PAYOUT,
        {
          amountInPaise,
          bankAccount: {
            holderName: holderName.trim(),
            ifsc: ifsc.trim().toUpperCase(),
            accountNumber: accountNumber.trim(),
            ...(bankName.trim() ? { bankName: bankName.trim() } : {}),
          },
        },
        { headers: { 'Idempotency-Key': idempotencyKey } }
      );
      toast.success('Payout requested and funds reserved pending manual admin transfer.');
      setShowWithdrawModal(false);
      setAmountText('');
      setAmountInPaise(null);
      setAccountNumber('');
      setConfirmAccount('');
      setIdempotencyKey(crypto.randomUUID());
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.wallet.summary }),
        qc.invalidateQueries({ queryKey: queryKeys.wallet.statement }),
        qc.invalidateQueries({ queryKey: queryKeys.wallet.payouts }),
      ]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Payout request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancelPayout = async (payoutId) => {
    setCancellingId(payoutId);
    try {
      await api.post(ENDPOINTS.PAYMENTS.CANCEL_PAYOUT(payoutId), { reason: 'Cancelled by seller' });
      toast.success('Payout cancelled and reserved funds returned to available wallet.');
      await Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.wallet.summary }),
        qc.invalidateQueries({ queryKey: queryKeys.wallet.statement }),
        qc.invalidateQueries({ queryKey: queryKeys.wallet.payouts }),
      ]);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not cancel payout.');
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Double-Entry Seller Ledger
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Escrow Wallet & Payouts
          </h1>
        </div>
        <button
          type="button"
          onClick={openModal}
          disabled={wallet.availableInPaise < 10000}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 disabled:opacity-40 transition"
        >
          <Building2 className="w-4 h-4" />
          Request Bank Payout
        </button>
      </div>

      {/* Three Distinct Ledger Projections */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Available Balance</span>
          <p className="text-2xl font-extrabold text-emerald-700 font-mono mt-1 tabular-nums">
            {formatPaise(wallet.availableInPaise)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Withdrawable released earnings (min ₹100)</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">Reserved for Payout</span>
          <p className="text-2xl font-extrabold text-amber-700 font-mono mt-1 tabular-nums">
            {formatPaise(wallet.reservedInPaise)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Locked in active withdrawal queue</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
          <span className="text-[10px] font-mono uppercase text-slate-400 font-bold">In Active Escrow</span>
          <p className="text-2xl font-extrabold text-slate-900 font-mono mt-1 tabular-nums">
            {formatPaise(wallet.inEscrowInPaise)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Net seller share across funded/delivered orders</p>
        </div>
      </div>

      {/* Payout Requests Table */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <h2 className="text-sm font-bold text-slate-900">Payout Requests</h2>
        {payouts.length === 0 ? (
          <p className="text-xs text-slate-500">No withdrawal requests submitted yet.</p>
        ) : (
          <div className="space-y-2.5">
            {payouts.map((p) => (
              <div key={p._id} className="p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className={`px-2 py-0.5 rounded border text-[10px] font-mono uppercase font-semibold ${PAYOUT_STATUS_BADGE[p.status] || ''}`}>
                      {p.status}
                    </span>
                    <span className="text-xs font-mono text-slate-600">
                      {p.bankAccount?.holderName} · {p.bankAccount?.ifsc} · ****{p.bankAccount?.accountNumberLast4}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 font-mono">
                    Requested {formatDateTime(p.requestedAt || p.createdAt)}
                    {p.bankReference ? ` · UTR: ${p.bankReference}` : ''}
                    {p.failureReason ? ` · Note: ${p.failureReason}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-sm font-extrabold font-mono text-slate-900">{formatPaise(p.amountInPaise)}</span>
                  {p.status === 'requested' && (
                    <button
                      type="button"
                      disabled={cancellingId === p._id}
                      onClick={() => handleCancelPayout(p._id)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-red-200 bg-red-50 text-red-700 text-[11px] font-semibold hover:bg-red-100"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      {cancellingId === p._id ? 'Cancelling...' : 'Cancel'}
                    </button>
                  )}
                </div>
              </div>
            ))}
            <PaginationBar
              hasPrev={payoutCursorStack.length > 0}
              hasNext={Boolean(nextPayoutCursor)}
              count={payouts.length}
              onPrev={() => setPayoutCursorStack((s) => s.slice(0, -1))}
              onNext={() => nextPayoutCursor && setPayoutCursorStack((s) => [...s, nextPayoutCursor])}
            />
          </div>
        )}
      </div>

      {/* Journal Statement */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-trust-600" />
          <h2 className="text-sm font-bold text-slate-900">Ledger Journal Statement</h2>
        </div>

        {statementItems.length === 0 ? (
          <p className="text-xs text-slate-500">No journal postings on your wallet accounts yet.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {statementItems.map((item, idx) => {
              const isCredit = item.side?.toLowerCase() === 'credit';
              return (
                <div key={`${item.entryId}-${idx}`} className="py-3 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${isCredit ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                      {isCredit ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 truncate">{item.memo || item.eventType}</p>
                      <p className="text-[11px] font-mono text-slate-400">
                        {item.eventType} · {item.accountKey?.startsWith('seller_available:') ? 'Available' : 'Reserved'} · {formatDateTime(item.createdAt)}
                      </p>
                    </div>
                  </div>
                  <span className={`font-mono font-bold tabular-nums ${isCredit ? 'text-emerald-700' : 'text-slate-700'}`}>
                    {isCredit ? '+' : '-'}{formatPaise(item.amountInPaise)}
                  </span>
                </div>
              );
            })}
          </div>
        )}

        <PaginationBar
          hasPrev={stmtCursorStack.length > 0}
          hasNext={Boolean(nextStmtCursor)}
          count={statementItems.length}
          onPrev={() => setStmtCursorStack((s) => s.slice(0, -1))}
          onNext={() => nextStmtCursor && setStmtCursorStack((s) => [...s, nextStmtCursor])}
        />
      </div>

      <Modal
        isOpen={showWithdrawModal}
        onClose={() => !submitting && setShowWithdrawModal(false)}
        title="Request Bank Payout"
        subtitle={`Available balance: ${formatPaise(wallet.availableInPaise)}`}
      >
        <form onSubmit={handleWithdrawSubmit} className="space-y-3.5">
          <MoneyInput
            label="Withdrawal Amount (₹)"
            value={amountText}
            onChange={setAmountText}
            onPaiseChange={setAmountInPaise}
            required
          />
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Account Holder Name</label>
            <input
              type="text"
              required
              value={holderName}
              onChange={(e) => setHolderName(e.target.value)}
              placeholder="As registered on bank account"
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">IFSC Code</label>
              <input
                type="text"
                required
                maxLength={11}
                value={ifsc}
                onChange={(e) => setIfsc(e.target.value.toUpperCase())}
                placeholder="HDFC0001234"
                className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-slate-50 uppercase"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bank Name (optional)</label>
              <input
                type="text"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                placeholder="HDFC Bank"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-xl bg-slate-50"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Account Number</label>
            <input
              type="password"
              required
              value={accountNumber}
              onChange={(e) => setAccountNumber(e.target.value)}
              placeholder="9–18 digits"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Confirm Account Number</label>
            <input
              type="text"
              required
              value={confirmAccount}
              onChange={(e) => setConfirmAccount(e.target.value)}
              placeholder="Re-enter account number"
              className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-xl bg-slate-50"
            />
          </div>
          <p className="text-[11px] text-slate-500">
            Payouts are queued in your reserved balance and transferred manually after admin approval. Bank details are encrypted with AES-256-GCM.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowWithdrawModal(false)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold">
              Cancel
            </button>
            <button type="submit" disabled={submitting} className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-bold disabled:opacity-50">
              {submitting ? 'Submitting...' : 'Submit Payout Request'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};

export default WalletPage;
