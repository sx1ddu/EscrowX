import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { Shield } from 'lucide-react';
import { refreshSession } from '../../store/slices/session.slice.js';
import toast from 'react-hot-toast';

const OAuthCallback = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  useEffect(() => {
    const errorCode = params.get('error');
    if (errorCode) {
      toast.error(`Sign-in failed (${errorCode}). Please try again.`);
      navigate('/login', { replace: true });
      return;
    }

    dispatch(refreshSession())
      .then((res) => {
        if (refreshSession.fulfilled.match(res)) {
          toast.success(`Authenticated as ${res.payload.user?.name || 'User'}`);
          navigate('/', { replace: true });
        } else {
          toast.error('Session initialization failed. Please sign in again.');
          navigate('/login', { replace: true });
        }
      })
      .catch(() => {
        toast.error('Session initialization failed.');
        navigate('/login', { replace: true });
      });
  }, [dispatch, navigate, params]);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-sm w-full text-center shadow-ledger-md">
        <div className="w-12 h-12 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-white mx-auto mb-4">
          <Shield className="w-6 h-6 text-trust-300 animate-pulse" />
        </div>
        <h3 className="text-base font-bold text-slate-900 tracking-tight">
          Verifying Session Cookie
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Completing secure token handshake with EscrowX Auth Gateway...
        </p>

        <div className="mt-6 flex justify-center">
          <div className="w-6 h-6 border-2 border-slate-200 border-t-trust-600 rounded-full animate-spin" />
        </div>
      </div>
    </div>
  );
};

export default OAuthCallback;
