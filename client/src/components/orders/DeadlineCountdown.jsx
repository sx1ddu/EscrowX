import { useEffect, useState } from 'react';
import { Clock } from 'lucide-react';
import { formatDeadline } from '../../utils/dates.js';

export function DeadlineCountdown({ deadline, label = 'Deadline', expiredLabel = 'Deadline passed' }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!deadline) return undefined;
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, [deadline]);

  if (!deadline) return null;

  const targetMs = new Date(deadline).getTime();
  const isExpired = Number.isFinite(targetMs) && targetMs <= now;
  const text = isExpired ? expiredLabel : formatDeadline(deadline, now);

  return (
    <div
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-medium ${
        isExpired
          ? 'bg-amber-50 border-amber-200 text-amber-800'
          : 'bg-slate-50 border-slate-200 text-slate-700'
      }`}
    >
      <Clock className="w-3.5 h-3.5 flex-shrink-0" />
      <span>{label}:</span>
      <span className="font-mono font-semibold">{text}</span>
    </div>
  );
}

export default DeadlineCountdown;
