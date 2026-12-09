import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Link, useNavigate } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import { Shield, Lock, Mail, User, Eye, EyeOff, ArrowRight, ShieldCheck, ShoppingBag, Store } from 'lucide-react';
import { registerUser } from '../../store/slices/session.slice.js';

const schema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: z.enum(['buyer', 'seller']),
});

const RegisterPage = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const { loading, error } = useSelector((state) => state.session);
  const [showPassword, setShowPassword] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { role: 'buyer' },
  });

  const selectedRole = watch('role');

  const onSubmit = async (data) => {
    const result = await dispatch(registerUser(data));
    if (registerUser.fulfilled.match(result)) {
      navigate('/verify-otp');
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
          Open an Escrow Account
        </h2>
        <p className="mt-1 text-xs text-slate-500">
          Join the trusted P2P ledger. Every trade backed by isolated escrow custody.
        </p>
      </div>

      <div className="sm:mx-auto sm:w-full sm:max-w-md">
        <div className="bg-white border border-slate-200 rounded-2xl shadow-ledger-md p-6 sm:p-8">

          {/* Account Role Selector */}
          <div className="mb-6">
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
              Select Account Capability
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="cursor-pointer">
                <input type="radio" {...register('role')} value="buyer" className="sr-only" />
                <div
                  className={`p-3 rounded-xl border text-left transition ${
                    selectedRole === 'buyer'
                      ? 'border-trust-600 bg-trust-50/50 shadow-2xs ring-1 ring-trust-600/30'
                      : 'border-slate-200 hover:border-slate-300 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <ShoppingBag
                      className={`w-4 h-4 ${
                        selectedRole === 'buyer' ? 'text-trust-600' : 'text-slate-400'
                      }`}
                    />
                    <span
                      className={`text-xs font-bold ${
                        selectedRole === 'buyer' ? 'text-trust-900' : 'text-slate-700'
                      }`}
                    >
                      Buyer
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Protected purchases with delivery verification.
                  </p>
                </div>
              </label>

              <label className="cursor-pointer">
                <input type="radio" {...register('role')} value="seller" className="sr-only" />
                <div
                  className={`p-3 rounded-xl border text-left transition ${
                    selectedRole === 'seller'
                      ? 'border-trust-600 bg-trust-50/50 shadow-2xs ring-1 ring-trust-600/30'
                      : 'border-slate-200 hover:border-slate-300 bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Store
                      className={`w-4 h-4 ${
                        selectedRole === 'seller' ? 'text-trust-600' : 'text-slate-400'
                      }`}
                    />
                    <span
                      className={`text-xs font-bold ${
                        selectedRole === 'seller' ? 'text-trust-900' : 'text-slate-700'
                      }`}
                    >
                      Seller
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-1">
                    Direct bank payouts and verified buyer funding.
                  </p>
                </div>
              </label>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Full Legal Name
              </label>
              <div className="relative">
                <input
                  {...register('name')}
                  type="text"
                  placeholder="e.g. Johnathan Doe"
                  className={`w-full pl-9 pr-3.5 py-2.5 border rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition ${
                    errors.name ? 'border-red-300 bg-red-50/20' : 'border-slate-200 bg-slate-50/50'
                  }`}
                />
                <User className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              </div>
              {errors.name && (
                <p className="text-[11px] text-red-600 mt-1">{errors.name.message}</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Email Address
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

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Master Password
              </label>
              <div className="relative">
                <input
                  {...register('password')}
                  type={showPassword ? 'text' : 'password'}
                  placeholder="••••••••"
                  className={`w-full pl-9 pr-10 py-2.5 border rounded-xl text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition ${
                    errors.password ? 'border-red-300 bg-red-50/20' : 'border-slate-200 bg-slate-50/50'
                  }`}
                />
                <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              {errors.password && (
                <p className="text-[11px] text-red-600 mt-1">{errors.password.message}</p>
              )}
            </div>

            <p className="text-[11px] text-slate-500 leading-normal pt-1">
              By opening an account, you agree to the EscrowX 2% protocol fee structure, dispute terms, and automated verification guidelines.
            </p>

            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 flex items-center justify-center gap-2 bg-slate-900 text-white py-2.5 rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs disabled:opacity-50"
            >
              {loading ? 'Creating Escrow Account...' : (
                <>
                  Generate Verification Code <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
            <span>Already have an account?</span>
            <Link
              to="/login"
              className="font-semibold text-trust-600 hover:text-trust-800 transition"
            >
              Sign In →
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

export default RegisterPage;
