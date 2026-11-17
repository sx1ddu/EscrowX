import { useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useDispatch } from 'react-redux';
import { Shield } from 'lucide-react';
import { setUser } from '../../store/slices/auth.slice.js';
import api from '../../store/api/axios.js';
import toast from 'react-hot-toast';

const OAuthCallback = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();

  useEffect(() => {
    const token = params.get('token');
    if (token) {
      localStorage.setItem('accessToken', token);
      api
        .get('/users/me')
        .then(({ data }) => {
          dispatch(setUser(data.data.user));
          toast.success(`Authenticated as ${data.data.user.name}`);
          navigate('/', { replace: true });
        })
        .catch(() => {
          toast.error('Session initialization failed.');
          navigate('/login', { replace: true });
        });
    } else {
      toast.error('Authentication token not received.');
      navigate('/login', { replace: true });
    }
  }, [dispatch, navigate, params]);

  return (
    <div className="min-h-screen bg-slate-100 flex flex-col items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-8 max-w-sm w-full text-center shadow-ledger-md">
        <div className="w-12 h-12 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-white mx-auto mb-4">
          <Shield className="w-6 h-6 text-trust-300 animate-pulse" />
        </div>
        <h3 className="text-base font-bold text-slate-900 tracking-tight">
          Verifying Identity Token
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          Securing session handshake with EscrowX Auth Gateway...
        </p>

        <div className="mt-6 flex justify-center">
          <div className="w-6 h-6 border-2 border-slate-200 border-t-trust-600 rounded-full animate-spin" />
        </div>
      </div>
    </div>
  );
};

export default OAuthCallback;
