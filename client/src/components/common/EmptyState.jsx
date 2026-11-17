import { ShieldAlert } from 'lucide-react';

const EmptyState = ({
  icon: Icon = ShieldAlert,
  title = 'No records located',
  description = 'There are no active entries matching your criteria in the ledger.',
  action = null,
  compact = false,
}) => {
  return (
    <div className={`flex flex-col items-center justify-center text-center bg-white border border-dashed border-slate-200 rounded-xl ${compact ? 'py-8 px-4' : 'py-16 px-6'} my-2`}>
      <div className="w-12 h-12 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-center text-slate-500 mb-3.5 shadow-2xs">
        <Icon className="w-6 h-6 stroke-[1.5]" />
      </div>
      <h3 className="text-slate-900 font-semibold text-base tracking-tight">{title}</h3>
      {description && (
        <p className="text-slate-500 text-xs sm:text-sm mt-1 max-w-md leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
};

export default EmptyState;
