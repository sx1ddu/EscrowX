import { useState, useRef, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { useSelector, useDispatch } from 'react-redux';
import { Shield, KeyRound, ArrowRight, ShieldCheck } from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import toast from 'react-hot-toast';
import { verifyOtp } from '../../store/slices/session.slice.js';

const VerifyOTPPage = () => {
  const [otp, setOtp] = useState(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [resendEmail, setResendEmail] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const inputsRef = useRef([]);
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { pendingUserId } = useSelector((state) => state.session);

  useEffect(() => {
    inputsRef.current[0]?.focus();
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const handleResend = async () => {
    if (cooldown > 0 || resending) return;
    if (!resendEmail.trim()) {
      toast.error('Please enter your registered email to resend the code.');
      return;
    }
    setResending(true);
    try {
      const { data } = await api.post(ENDPOINTS.AUTH.RESEND_OTP, {
        email: resendEmail.trim(),
        purpose: 'verify_email',
      });
      toast.success(data?.message || 'If an account exists, a verification code has been sent.');
      setCooldown(60);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to resend verification code.');
    } finally {
      setResending(false);
    }
  };

  const handleChange = (val, idx) => {
    // Only accept numeric
    if (!/^\d*$/.test(val)) return;

    const next = [...otp];
    // Handle paste of 6 digits
    if (val.length > 1) {
      const digits = val.slice(0, 6).split('');
      digits.forEach((d, i) => {
        if (i < 6) next[i] = d;
      });
      setOtp(next);
      const nextFocus = Math.min(digits.length, 5);
      inputsRef.current[nextFocus]?.focus();
      return;
    }

    next[idx] = val;
    setOtp(next);
    setErrorMsg('');

    if (val && idx < 5) {
      inputsRef.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (e, idx) => {
    if (e.key === 'Backspace' && !otp[idx] && idx > 0) {
      inputsRef.current[idx - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && idx > 0) {
      inputsRef.current[idx - 1]?.focus();
    }
    if (e.key === 'ArrowRight' && idx < 5) {
      inputsRef.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData('text').trim();
    if (/^\d{6}$/.test(pasted)) {
      const digits = pasted.split('');
      setOtp(digits);
      inputsRef.current[5]?.focus();
    }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    const code = otp.join('');
    if (code.length !== 6) {
      setErrorMsg('Please enter all 6 digits of your verification code.');
      return;
    }

    setLoading(true);
    setErrorMsg('');

    try {
      const result = await dispatch(verifyOtp({ userId: pendingUserId, otp: code }));
      if (verifyOtp.fulfilled.match(result)) {
        toast.success('Email verified successfully! Welcome to EscrowX.');
        navigate('/', { replace: true });
      } else {
        const msg = result.payload || 'Invalid or expired verification code.';
        setErrorMsg(msg);
        toast.error(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col justify-center py-12 px-4 sm:px-6 lg:px-8">
      <div className="sm:mx-auto sm:w-full sm:max-w-md text-center mb-6">
        <Link to="/" className="inline-flex items-center gap-2.5 group">
          <div className="w-10 h-10 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-white shadow-xs group-hover:bg-trust-700 transition">
            <Shield className="w-5 h-5 text-trust-300" />
          </div>
          <span className="font-extrabold text-2xl tracking-tight text-slate-900">
            ESCROW<span className="text-trust-600">X</span>
          </span>
        </Link>
        <h2 className="mt-4 text-xl font-bold tracking-tight text-slate-900">
          Two-Factor Email Verification
        </h2>
        <p className="mt-1 text-xs text-slate-500 max-w-sm mx-auto">
          Please enter the 6-digit cryptographic security code dispatched to your registered email inbox.
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-ledger-md p-6 sm:p-8 text-center">
          <div className="w-12 h-12 rounded-xl bg-trust-50 border border-trust-100 flex items-center justify-center text-trust-600 mx-auto mb-6">
            <KeyRound className="w-6 h-6" />
          </div>

          {errorMsg && (
            <div className="mb-5 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700 text-left">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-6">
            <div className="flex gap-2 sm:gap-3 justify-center on-paste" onPaste={handlePaste}>
              {otp.map((digit, idx) => (
                <input
                  key={idx}
                  ref={(el) => (inputsRef.current[idx] = el)}
                  value={digit}
                  onChange={(e) => handleChange(e.target.value, idx)}
                  onKeyDown={(e) => handleKeyDown(e, idx)}
                  maxLength={1}
                  type="text"
                  inputMode="numeric"
                  className="w-11 h-13 sm:w-12 sm:h-14 text-center text-xl font-bold font-mono tabular-nums bg-slate-50 border-2 border-slate-200 rounded-xl focus:bg-white focus:outline-none focus:border-trust-600 focus:ring-2 focus:ring-trust-600/20 transition"
                  disabled={loading}
                />
              ))}
            </div>

            <button
              type="submit"
              disabled={loading || otp.join('').length !== 6}
              className="w-full flex items-center justify-center gap-2 bg-slate-900 text-white py-2.5 rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {loading ? 'Authenticating Token...' : (
                <>
                  Verify Code & Access Ledger <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-100 space-y-2">
            <div className="flex items-center gap-2">
              <input
                type="email"
                value={resendEmail}
                onChange={(e) => setResendEmail(e.target.value)}
                placeholder="Email for resend (if expired)"
                className="flex-1 px-3 py-1.5 text-xs bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:border-trust-600"
              />
              <button
                type="button"
                onClick={handleResend}
                disabled={resending || cooldown > 0}
                className="px-3 py-1.5 text-xs font-semibold text-trust-700 bg-trust-50 border border-trust-200 rounded-lg hover:bg-trust-100 disabled:opacity-50"
              >
                {cooldown > 0 ? `Resend (${cooldown}s)` : resending ? 'Sending...' : 'Resend OTP'}
              </button>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <Link to="/login" className="hover:text-slate-800 transition">
              ← Return to Sign In
            </Link>
            <span className="text-[11px] font-mono text-slate-400">
              Escrow Verification Gateway
            </span>
          </div>
        </div>

        <div className="mt-6 text-center flex items-center justify-center gap-1.5 text-xs text-slate-500">
          <ShieldCheck className="w-4 h-4 text-emerald-600" />
          <span>Protected by EscrowX 256-bit Settlement Protocol</span>
        </div>
      </div>
    </div>
  );
};

export default VerifyOTPPage;
