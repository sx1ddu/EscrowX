import { ChevronLeft, ChevronRight } from 'lucide-react';

export function PaginationBar({
  hasPrev = false,
  hasNext = false,
  onPrev,
  onNext,
  count = 0,
  totalLabel,
  loading = false,
}) {
  return (
    <div className="flex items-center justify-between gap-3 pt-4 border-t border-slate-200 text-xs text-slate-600">
      <div className="font-mono text-[11px] text-slate-500">
        {totalLabel || `Showing ${count} record${count === 1 ? '' : 's'}`}
      </div>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={onPrev}
          disabled={!hasPrev || loading}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          Previous
        </button>
        <button
          type="button"
          onClick={onNext}
          disabled={!hasNext || loading}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-700 font-medium hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed transition"
        >
          Next
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}

export default PaginationBar;
