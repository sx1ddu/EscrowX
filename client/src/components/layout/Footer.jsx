import { Link } from 'react-router-dom';
import { Shield, Lock, CheckCircle2 } from 'lucide-react';

const Footer = () => {
  return (
    <footer className="bg-slate-900 text-slate-300 border-t border-slate-800 mt-auto pt-14 pb-8">
      <div className="max-w-7xl mx-auto px-4 sm:px-6">
        {/* Main Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-8 pb-12 border-b border-slate-800">

          {/* Brand Column */}
          <div className="lg:col-span-2 space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-trust-600 flex items-center justify-center text-white shadow-xs">
                <Shield className="w-4 h-4 text-white" />
              </div>
              <span className="font-extrabold text-lg text-white tracking-tight">
                ESCROW<span className="text-trust-400">X</span>
              </span>
            </div>

            <p className="text-xs text-slate-400 leading-relaxed max-w-sm">
              EscrowX is a high-assurance financial escrow marketplace designed for secure peer-to-peer commerce.
              All purchase capital is held in isolated custody until buyer delivery confirmation or automated ledger settlement.
            </p>

            <div className="flex items-center gap-4 pt-2 text-xs font-mono text-slate-400">
              <span className="flex items-center gap-1.5 text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" /> Immutable Double-Entry Ledger
              </span>
            </div>
          </div>

          {/* Column 2: Escrow Protocol */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              The Protocol
            </h4>
            <ul className="space-y-2 text-xs text-slate-400">
              <li>
                <Link to="/" className="hover:text-white transition">How Escrow Works</Link>
              </li>
              <li>
                <Link to="/" className="hover:text-white transition">Buyer Protection</Link>
              </li>
              <li>
                <Link to="/" className="hover:text-white transition">Seller Disbursement Guarantee</Link>
              </li>
              <li>
                <span className="text-slate-500">2% Flat Protocol Fee</span>
              </li>
              <li>
                <span className="text-slate-500">7-Day Auto-Release Window</span>
              </li>
            </ul>
          </div>

          {/* Column 3: Marketplace */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              Marketplace
            </h4>
            <ul className="space-y-2 text-xs text-slate-400">
              <li>
                <Link to="/?category=Electronics" className="hover:text-white transition">Electronics</Link>
              </li>
              <li>
                <Link to="/?category=Clothing" className="hover:text-white transition">Clothing & Fashion</Link>
              </li>
              <li>
                <Link to="/?category=Books" className="hover:text-white transition">Books & Literature</Link>
              </li>
              <li>
                <Link to="/?category=Furniture" className="hover:text-white transition">Furniture & Home</Link>
              </li>
              <li>
                <Link to="/?category=Vehicles" className="hover:text-white transition">Vehicles & Mobility</Link>
              </li>
            </ul>
          </div>

          {/* Column 4: Trust & Compliance */}
          <div className="space-y-3">
            <h4 className="text-xs font-bold uppercase tracking-wider text-white font-mono">
              Safety & Dispute
            </h4>
            <ul className="space-y-2 text-xs text-slate-400">
              <li>
                <span className="hover:text-white transition cursor-default">AI-Assisted Dispute Triage</span>
              </li>
              <li>
                <span className="hover:text-white transition cursor-default">Razorpay HMAC Signed Verification</span>
              </li>
              <li>
                <span className="hover:text-white transition cursor-default">Bank Payout Integration</span>
              </li>
              <li>
                <span className="hover:text-white transition cursor-default">Zero-Chargeback Architecture</span>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom Bar */}
        <div className="pt-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500">
          <p>© {new Date().getFullYear()} EscrowX Financial Technologies. All rights reserved.</p>
          <div className="flex items-center gap-6">
            <span className="inline-flex items-center gap-1.5 text-slate-400 font-mono text-[11px]">
              <Lock className="w-3 h-3 text-trust-400" /> 256-Bit TLS End-to-End Encryption
            </span>
          </div>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
