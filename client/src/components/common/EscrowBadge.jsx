import { Clock, Lock, Truck, CheckCircle2, AlertTriangle, RefreshCw, XCircle } from 'lucide-react';

const statusConfig = {
  pending: {
    label: 'Awaiting Payment',
    subtext: 'Escrow Unfunded',
    icon: Clock,
    classes: 'bg-slate-100 text-slate-700 border-slate-300',
    dotColor: 'bg-slate-400',
  },
  funded: {
    label: 'Funds in Escrow',
    subtext: 'Capital Protected',
    icon: Lock,
    classes: 'bg-amber-50 text-amber-800 border-amber-300',
    dotColor: 'bg-amber-500',
  },
  delivered: {
    label: 'Item Delivered',
    subtext: 'Buyer Inspection Window',
    icon: Truck,
    classes: 'bg-blue-50 text-blue-800 border-blue-300',
    dotColor: 'bg-blue-500',
  },
  released: {
    label: 'Escrow Settled',
    subtext: 'Funds Released to Seller',
    icon: CheckCircle2,
    classes: 'bg-emerald-50 text-emerald-800 border-emerald-300',
    dotColor: 'bg-emerald-500',
  },
  disputed: {
    label: 'Dispute Open',
    subtext: 'Escrow Frozen for Arbitration',
    icon: AlertTriangle,
    classes: 'bg-red-50 text-red-800 border-red-300',
    dotColor: 'bg-red-500',
  },
  refunded: {
    label: 'Refunded',
    subtext: 'Returned to Buyer',
    icon: RefreshCw,
    classes: 'bg-purple-50 text-purple-800 border-purple-300',
    dotColor: 'bg-purple-500',
  },
  cancelled: {
    label: 'Order Voided',
    subtext: 'Cancelled Prior to Funding',
    icon: XCircle,
    classes: 'bg-slate-100 text-slate-500 border-slate-200',
    dotColor: 'bg-slate-400',
  },
};

const EscrowBadge = ({ status, size = 'sm', showIcon = true, detailed = false }) => {
  const config = statusConfig[status] || statusConfig.pending;
  const Icon = config.icon;

  if (detailed) {
    return (
      <div className={`inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg border text-xs font-medium shadow-2xs ${config.classes}`}>
        {showIcon && <Icon className="w-4 h-4 flex-shrink-0" />}
        <div className="flex flex-col text-left">
          <span className="font-semibold leading-tight">{config.label}</span>
          <span className="text-[10px] opacity-75 font-normal">{config.subtext}</span>
        </div>
      </div>
    );
  }

  const sizeClasses = {
    xs: 'px-2 py-0.5 text-[11px] gap-1',
    sm: 'px-2.5 py-1 text-xs gap-1.5',
    md: 'px-3 py-1.5 text-sm gap-2',
  }[size] || 'px-2.5 py-1 text-xs gap-1.5';

  return (
    <span
      className={`inline-flex items-center rounded-md border font-medium ${sizeClasses} ${config.classes}`}
      title={config.subtext}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${config.dotColor} flex-shrink-0`} />
      {showIcon && <Icon className="w-3.5 h-3.5 flex-shrink-0" />}
      <span className="tracking-tight">{config.label}</span>
    </span>
  );
};

export default EscrowBadge;
