import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  Clock,
  ShieldCheck,
  FileText,
} from 'lucide-react';
import api from '../../store/api/axios.js';
import toast from 'react-hot-toast';
import Modal from '../../components/common/Modal.jsx';
import Loader from '../../components/common/Loader.jsx';

const formatCurrency = (val) => `₹${Number(val || 0).toLocaleString('en-IN')}`;

const typeLabels = {
  escrow_funding:  { label: 'Escrow Funded', color: 'bg-blue-50 text-blue-700 border-blue-200' },
  escrow_release:  { label: 'Escrow Settled', color: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  platform_fee:    { label: 'Platform Fee (2%)', color: 'bg-purple-50 text-purple-700 border-purple-200' },
  buyer_refund:    { label: 'Buyer Refund', color: 'bg-amber-50 text-amber-800 border-amber-200' },
  seller_payout:   { label: 'Bank Withdrawal', color: 'bg-slate-100 text-slate-800 border-slate-300' },
  payout_reversal: { label: 'Payout Reversal', color: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
  adjustment:      { label: 'Ledger Adjustment', color: 'bg-gray-100 text-gray-700 border-gray-300' },
};

const WalletPage = () => {
  const [wallet, setWallet] = useState({ balance: 0, pendingPayouts: 0, totalWithdrawn: 0 });
  const [transactions, setTransactions] = useState([]);
  const [payouts, setPayouts] = useState([]);
  const [loading, setLoading] = useState(true);

  // Filter state for transactions
  const [directionFilter, setDirectionFilter] = useState('all');

  // Withdrawal modal state
  const [showWithdrawModal, setShowWithdrawModal] = useState(false);
  const [submittingWithdraw, setSubmittingWithdraw] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [confirmAccount, setConfirmAccount] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [accountHolderName, setAccountHolderName] = useState('');
  const [bankName, setBankName] = useState('');

  const fetchWalletData = useCallback(async () => {
    try {
      const [walletRes, txRes, payoutsRes] = await Promise.all([
        api.get('/payments/wallet'),
        api.get('/payments/transactions?limit=50'),
        api.get('/payments/payouts'),
      ]);

      setWallet(walletRes.data.data.wallet || { balance: 0, pendingPayouts: 0, totalWithdrawn: 0 });
      setTransactions(txRes.data.data.transactions || []);
      setPayouts(payoutsRes.data.data.payouts || []);
    } catch {
      toast.error('Failed to load wallet ledger data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchWalletData();
  }, [fetchWalletData]);

  useEffect(() => {
    const handleOrderStatus = (event) => {
      const { status } = event.detail || {};
      if (status === 'released' || status === 'refunded') fetchWalletData();
    };

    window.addEventListener('escrowx:order-status', handleOrderStatus);
    return () => window.removeEventListener('escrowx:order-status', handleOrderStatus);
  }, [fetchWalletData]);

  const handleWithdrawSubmit = async (e) => {
    e.preventDefault();
    const amt = Number(withdrawAmount);

    if (!amt || amt < 100) return toast.error('Minimum withdrawal amount is ₹100.');
    if (amt > (wallet.balance || 0)) return toast.error('Insufficient available balance.');
    if (!accountNumber || accountNumber !== confirmAccount) {
      return toast.error('Bank account numbers do not match.');
    }
    if (!ifscCode.trim() || ifscCode.trim().length !== 11) {
      return toast.error('Please enter a valid 11-character Indian Financial System Code (IFSC).');
    }
    if (!accountHolderName.trim()) {
      return toast.error('Account holder name is required.');
    }

    setSubmittingWithdraw(true);
    try {
      const res = await api.post('/payments/payout', {
        amount: amt,
        bankDetails: {
          accountNumber: accountNumber.trim(),
          ifscCode: ifscCode.trim().toUpperCase(),
          accountHolderName: accountHolderName.trim(),
          bankName: bankName.trim() || 'Bank',
        },
      });

      toast.success(res.data?.message || 'Withdrawal submitted. Payout in process.');
      setShowWithdrawModal(false);
      setWithdrawAmount('');
      setAccountNumber('');
      setConfirmAccount('');
      setIfscCode('');
      setAccountHolderName('');
      setBankName('');
      await fetchWalletData();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to submit withdrawal request.');
    } finally {
      setSubmittingWithdraw(false);
    }
  };

  const filteredTransactions = transactions.filter((tx) => {
    if (directionFilter === 'all') return true;
    return tx.direction === directionFilter;
  });

  if (loading) return <Loader text="Querying double-entry ledger..." fullPage={true} />;

  return (
    <div className="max-w-5xl mx-auto space-y-8 pb-12">

      {/* ── 1. HEADER & ACTION ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-trust-600" />
            <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
              Financial Custody
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Escrow Ledger & Wallet
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Immutable financial accounting, available balances, and verified bank payouts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowWithdrawModal(true)}
          disabled={(wallet.balance || 0) < 100}
          className="inline-flex items-center gap-2 px-5 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed self-start sm:self-auto"
        >
          <Building2 className="w-4 h-4 text-trust-300" />
          Request Bank Withdrawal
        </button>
      </div>

      {/* ── 2. LEDGER BALANCE CARDS ── */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">

        {/* Primary Available Balance (8 cols) */}
        <div className="md:col-span-8 bg-slate-900 text-white rounded-3xl p-6 sm:p-8 flex flex-col justify-between shadow-ledger-md">
          <div className="flex items-center justify-between">
            <span className="text-[11px] uppercase tracking-wider font-mono font-bold text-slate-400">
              Available Withdrawable Balance
            </span>
            <span className="inline-flex items-center gap-1.5 text-xs text-emerald-400 font-mono font-medium">
              <ShieldCheck className="w-3.5 h-3.5" /> Settled in Ledger
            </span>
          </div>

          <div className="my-6">
            <p className="text-4xl sm:text-5xl font-extrabold tracking-tight font-mono tabular-nums">
              {formatCurrency(wallet.balance)}
            </p>
            <p className="text-xs text-slate-400 mt-2 font-mono">
              Indian Rupee (INR) · Atomically available for NEFT/IMPS bank transfer
            </p>
          </div>

          <div className="text-[11px] text-slate-400 font-mono flex items-center gap-2 pt-3 border-t border-slate-800">
            <Clock className="w-3.5 h-3.5 text-trust-400" />
            Payout clearance SLA: 1 to 3 banking business days
          </div>
        </div>

        {/* Secondary Metric Cards (4 cols) */}
        <div className="md:col-span-4 flex flex-col justify-between gap-4">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-mono font-bold block">
              Pending Bank Clearance
            </span>
            <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatCurrency(wallet.pendingPayouts)}
            </p>
            <span className="text-[11px] text-amber-700 mt-1 flex items-center gap-1 font-mono">
              <Clock className="w-3 h-3" /> Under banking gateway processing
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl p-5 shadow-2xs">
            <span className="text-[10px] text-slate-400 uppercase tracking-wider font-mono font-bold block">
              Historical Disbursed Payouts
            </span>
            <p className="text-2xl font-extrabold text-slate-900 font-mono tabular-nums mt-1">
              {formatCurrency(wallet.totalWithdrawn)}
            </p>
            <span className="text-[11px] text-emerald-700 mt-1 flex items-center gap-1 font-mono">
              <CheckCircle2 className="w-3 h-3" /> Completed bank transfers
            </span>
          </div>
        </div>

      </div>

      {/* ── 3. PAYOUT REQUESTS HISTORY (IF ANY) ── */}
      {payouts.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
            Bank Disbursement Request History
          </h2>

          <div className="divide-y divide-slate-100">
            {payouts.map((p) => {
              const statusColors = {
                processed: 'bg-emerald-50 text-emerald-800 border-emerald-200',
                processing: 'bg-blue-50 text-blue-800 border-blue-200',
                pending: 'bg-amber-50 text-amber-800 border-amber-200',
                failed: 'bg-red-50 text-red-800 border-red-200',
                cancelled: 'bg-slate-100 text-slate-600 border-slate-200',
              }[p.status] || 'bg-slate-100 text-slate-700 border-slate-200';

              return (
                <div key={p._id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 text-sm tabular-nums">
                        {formatCurrency(p.amount)}
                      </span>
                      <span className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase ${statusColors}`}>
                        {p.status}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 font-mono mt-0.5">
                      {p.bankDetails?.bankName || 'Bank'} · Account {p.bankDetails?.accountNumberMasked || '••••'} · IFSC: {p.bankDetails?.ifscCode}
                    </p>
                  </div>

                  <span className="text-[11px] text-slate-400 font-mono">
                    {new Date(p.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ── 4. IMMUTABLE TRANSACTION AUDIT LEDGER ── */}
      <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Audit-Verified Transaction Ledger
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Append-only double-entry records tied to cryptographic state transitions.
            </p>
          </div>

          {/* Direction Filter */}
          <div className="flex items-center gap-1">
            {['all', 'credit', 'debit'].map((dir) => (
              <button
                key={dir}
                type="button"
                onClick={() => setDirectionFilter(dir)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize font-mono transition ${
                  directionFilter === dir
                    ? 'bg-slate-900 text-white shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100'
                }`}
              >
                {dir === 'all' ? 'All Activity' : `${dir}s`}
              </button>
            ))}
          </div>
        </div>

        {filteredTransactions.length === 0 ? (
          <div className="py-12 text-center text-slate-400 text-xs">
            <FileText className="w-8 h-8 text-slate-300 mx-auto mb-2" />
            No ledger transactions located for this filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                  <th className="py-3 px-4">Transaction Details</th>
                  <th className="py-3 px-4 font-mono">Amount (INR)</th>
                  <th className="py-3 px-4 font-mono">Balance After</th>
                  <th className="py-3 px-4 text-right font-mono">Recorded Timestamp</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {filteredTransactions.map((tx) => {
                  const badge = typeLabels[tx.type] || {
                    label: tx.type,
                    color: 'bg-slate-100 text-slate-700 border-slate-200',
                  };
                  const isCredit = tx.direction === 'credit';

                  return (
                    <tr key={tx._id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-2">
                          <span className={`inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-wider ${badge.color}`}>
                            {badge.label}
                          </span>
                        </div>
                        <p className="text-xs text-slate-800 font-semibold mt-1">
                          {tx.description || 'Escrow settlement ledger entry'}
                        </p>
                        <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                          HASH: {tx.transactionId}
                        </p>
                      </td>

                      <td className="py-3.5 px-4 font-mono font-bold tabular-nums">
                        <div className={`flex items-center gap-1 ${isCredit ? 'text-emerald-700' : 'text-slate-900'}`}>
                          {isCredit ? <ArrowDownLeft className="w-3.5 h-3.5" /> : <ArrowUpRight className="w-3.5 h-3.5 text-slate-400" />}
                          <span>{isCredit ? '+' : '-'}{formatCurrency(tx.amount)}</span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-slate-600 tabular-nums">
                        {tx.balanceAfter !== undefined ? formatCurrency(tx.balanceAfter) : '—'}
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono text-[11px] text-slate-400">
                        {new Date(tx.createdAt).toLocaleString('en-IN', {
                          dateStyle: 'short',
                          timeStyle: 'short',
                        })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── MODAL: REQUEST BANK WITHDRAWAL ── */}
      <Modal
        isOpen={showWithdrawModal}
        onClose={() => !submittingWithdraw && setShowWithdrawModal(false)}
        title="Withdraw Funds to Verified Bank"
        subtitle={`Available for withdrawal: ${formatCurrency(wallet.balance)}`}
      >
        <form onSubmit={handleWithdrawSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Withdrawal Amount (₹) *
            </label>
            <input
              type="number"
              min={100}
              max={wallet.balance || 0}
              step={1}
              required
              placeholder="Minimum ₹100"
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-trust-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Account Holder Full Name *
            </label>
            <input
              type="text"
              required
              placeholder="Name as registered with your bank"
              value={accountHolderName}
              onChange={(e) => setAccountHolderName(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-trust-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Bank Account Number *
              </label>
              <input
                type="password"
                required
                placeholder="Account number"
                value={accountNumber}
                onChange={(e) => setAccountNumber(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-trust-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Confirm Account Number *
              </label>
              <input
                type="text"
                required
                placeholder="Re-enter account number"
                value={confirmAccount}
                onChange={(e) => setConfirmAccount(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-trust-600"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                IFSC Code (11 Chars) *
              </label>
              <input
                type="text"
                required
                maxLength={11}
                placeholder="e.g. HDFC0001234"
                value={ifscCode}
                onChange={(e) => setIfscCode(e.target.value.toUpperCase())}
                className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-trust-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Bank Name (Optional)
              </label>
              <input
                type="text"
                placeholder="e.g. HDFC Bank, SBI"
                value={bankName}
                onChange={(e) => setBankName(e.target.value)}
                className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-trust-600"
              />
            </div>
          </div>

          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-[11px] text-slate-600 leading-relaxed font-mono">
            🛡️ Payout amounts are atomically debited from your EscrowX wallet. Payouts are routed through verified Reserve Bank clearing channels.
          </div>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setShowWithdrawModal(false)}
              disabled={submittingWithdraw}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submittingWithdraw}
              className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition disabled:opacity-50"
            >
              {submittingWithdraw ? 'Submitting Request...' : 'Confirm Bank Transfer'}
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
};

export default WalletPage;
