import { Shield } from 'lucide-react';

const Loader = ({ size = 'md', text = '', fullPage = false }) => {
  const sizes = {
    sm: { box: 'w-6 h-6', ring: 'w-6 h-6 border-2', icon: 'w-3 h-3' },
    md: { box: 'w-10 h-10', ring: 'w-10 h-10 border-2', icon: 'w-5 h-5' },
    lg: { box: 'w-16 h-16', ring: 'w-16 h-16 border-3', icon: 'w-8 h-8' },
  }[size] || { box: 'w-10 h-10', ring: 'w-10 h-10 border-2', icon: 'w-5 h-5' };

  const content = (
    <div className="flex flex-col items-center justify-center gap-3.5 py-8">
      <div className={`relative ${sizes.box} flex items-center justify-center`}>
        <div className={`absolute inset-0 ${sizes.ring} border-slate-200 border-t-trust-600 rounded-full animate-spin`} />
        <Shield className={`${sizes.icon} text-trust-600/70`} />
      </div>
      {text && (
        <div className="text-center">
          <p className="text-xs font-medium text-slate-600 tracking-wide uppercase">{text}</p>
          <p className="text-[11px] text-slate-400 mt-0.5">Escrow ledger verification in progress</p>
        </div>
      )}
    </div>
  );

  if (fullPage) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center p-6">
        {content}
      </div>
    );
  }

  return content;
};

export default Loader;
