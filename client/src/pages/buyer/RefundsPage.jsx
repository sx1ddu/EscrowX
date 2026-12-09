import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { formatDateTime } from '../../utils/dates.js';
import PaginationBar from '../../components/ui/PaginationBar.jsx';
import Loader from '../../components/common/Loader.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';

const STATUS_BADGE = {
  pending: 'bg-amber-50 text-amber-800 border-amber-200',
  processing: 'bg-blue-50 text-blue-800 border-blue-200',
  succeeded: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  failed: 'bg-red-50 text-red-800 border-red-200',
  manual_review: 'bg-purple-50 text-purple-800 border-purple-200',
};

const RefundsPage = () => {
  const [cursorStack, setCursorStack] = useState([]);
  const currentCursor = cursorStack[cursorStack.length - 1];

  const { data, isLoading } = useQuery({
    queryKey: [...queryKeys.wallet.refunds, currentCursor || 'first'],
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.PAYMENTS.REFUNDS, {
        params: { limit: 20, ...(currentCursor ? { cursor: currentCursor } : {}) },
      });
      return res?.data || res;
    },
  });

  const refunds = data?.refunds || data?.items || [];
  const nextCursor = data?.nextCursor || null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <div>
        <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
          Buyer Settlement History
        </span>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          My Refunds
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Track escrow refund obligations, gateway settlement status, and reference IDs.
        </p>
      </div>

      {isLoading ? (
        <Loader text="Loading refund records..." />
      ) : refunds.length === 0 ? (
        <EmptyState
          icon={RefreshCw}
          title="No refunds recorded"
          description="Any refund initiated from cancelled or disputed orders appears here with live gateway status."
          action={
            <Link
              to="/orders"
              className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold"
            >
              View Orders
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {refunds.map((rf) => (
            <div
              key={rf._id}
              className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-md border text-[10px] font-mono uppercase font-semibold ${STATUS_BADGE[rf.status] || 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                    {rf.status}
                  </span>
                  <span className="text-xs font-mono text-slate-500">
                    Reason: {rf.reason}
                  </span>
                </div>
                <p className="text-xs text-slate-600">
                  Order:{' '}
                  <Link to={`/orders/${rf.order?._id || rf.order}`} className="font-mono text-trust-700 underline">
                    #{String(rf.order?._id || rf.order).slice(-8)}
                  </Link>
                  {' · '}Created {formatDateTime(rf.createdAt)}
                </p>
                {rf.failureReason && (
                  <p className="text-[11px] text-red-600 font-mono">Note: {rf.failureReason}</p>
                )}
              </div>

              <div className="text-right font-mono">
                <p className="text-base font-extrabold text-slate-900">{formatPaise(rf.amountInPaise)}</p>
                {rf.razorpayRefundId && (
                  <p className="text-[10px] text-slate-400">Ref: {rf.razorpayRefundId}</p>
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
    </div>
  );
};

export default RefundsPage;
