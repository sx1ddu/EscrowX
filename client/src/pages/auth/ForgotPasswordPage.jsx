import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { Shield, ArrowLeft, Mail, ArrowRight, ShieldCheck, KeyRound } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';

const schema = z.object({
  email: z.string().email('Please enter a valid registered email address'),
});

const ForgotPasswordPage = () => {
  const navigate = useNavigate();
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
  });

  const onSubmit = async (data) => {
    setSubmitting(true);
    setErrorMsg('');
    try {
      const res = await api.post('/auth/forgot-password', { email: data.email });
      toast.success(
        res.data?.message || 'If an account exists, a verification code has been sent.'
      );
      navigate(`/reset-password?email=${encodeURIComponent(data.email)}`);
    } catch (err) {
      const msg =
        err.response?.status === 429
          ? err.response?.data?.message || 'Too many requests. Please try again later.'
          : 'If an account exists, a verification code has been sent.';
      if (err.response?.status === 429) {
        setErrorMsg(msg);
        toast.error(msg);
      } else {
        toast.success(msg);
        navigate(`/reset-password?email=${encodeURIComponent(data.email)}`);
      }
    } finally {
      setSubmitting(false);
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
          Account Credential Recovery
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          We will transmit an OTP recovery code to verify your identity.
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-ledger-md p-6 sm:p-8">
          <div className="w-10 h-10 rounded-xl bg-trust-50 border border-trust-100 flex items-center justify-center text-trust-600 mb-5">
            <KeyRound className="w-5 h-5" />
          </div>

          {errorMsg && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {errorMsg}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Registered Email Address
              </label>
              <div className="relative">
                <input
                  {...register('email')}
                  type="email"
                  placeholder="name@example.com"
                  className={`w-full pl-9 pr-3.5 py-2.5 border rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition ${
                    errors.email ? 'border-red-300 bg-red-50/20' : 'border-slate-200 bg-slate-50/50'
                  }`}
                />
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              {errors.email && (
                <p className="text-[11px] text-red-600 mt-1">{errors.email.message}</p>
              )}
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full mt-2 flex items-center justify-center gap-2 bg-slate-900 text-white py-2.5 rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs disabled:opacity-50"
            >
              {submitting ? 'Transmitting Code...' : (
                <>
                  Send Recovery OTP <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 text-center">
            <Link
              to="/login"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-slate-900 transition"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Sign In
            </Link>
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

export default ForgotPasswordPage;
