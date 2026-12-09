import { CheckCircle2, Clock } from 'lucide-react';
import { formatDateTime } from '../../utils/dates.js';

const CANONICAL_STAGES = [
  { key: 'pending', label: 'Order Reserved', desc: 'Reservation held while buyer completes checkout.' },
  { key: 'funded', label: 'Escrow Funded', desc: 'Captured payment verified and locked in ledger.' },
  { key: 'delivered', label: 'Marked Delivered', desc: 'Seller recorded shipment / delivery proof.' },
  { key: 'released', label: 'Escrow Settled', desc: 'Funds released to seller wallet.' },
];

export function OrderTimeline({ order }) {
  if (!order) return null;
  const timeline = Array.isArray(order.timeline) ? order.timeline : [];
  const status = order.escrowStatus;

  return (
    <div className="space-y-4">
      {!['disputed', 'refunded', 'cancelled'].includes(status) && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
          {CANONICAL_STAGES.map((stage, idx) => {
            const stageIdx = CANONICAL_STAGES.findIndex((s) => s.key === status);
            const reached = stageIdx >= idx;
            return (
              <div
                key={stage.key}
                className={`p-2.5 rounded-xl border text-xs ${
                  reached
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                    : 'bg-slate-50 border-slate-200 text-slate-500'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {reached ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 flex-shrink-0" />
                  ) : (
                    <Clock className="w-3.5 h-3.5 text-slate-400 flex-shrink-0" />
                  )}
                  <span className="truncate">{stage.label}</span>
                </div>
                <p className="text-[10px] mt-1 opacity-80 leading-snug">{stage.desc}</p>
              </div>
            );
          })}
        </div>
      )}

      {timeline.length > 0 && (
        <div className="space-y-2.5 pt-2 border-t border-slate-100">
          <h4 className="text-[11px] font-mono uppercase tracking-wider text-slate-400 font-bold">
            Audit Event Log
          </h4>
          <ol className="space-y-2">
            {timeline.map((entry, idx) => (
              <li
                key={`${entry.event || idx}-${entry.timestamp || idx}`}
                className="flex items-start justify-between gap-3 text-xs bg-slate-50 px-3 py-2 rounded-lg border border-slate-100"
              >
                <div>
                  <p className="font-medium text-slate-800">{entry.event || entry.note || 'State update'}</p>
                  {entry.note && entry.event && (
                    <p className="text-[11px] text-slate-500 mt-0.5">{entry.note}</p>
                  )}
                </div>
                <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                  {formatDateTime(entry.timestamp || entry.at)}
                </span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}

export default OrderTimeline;
