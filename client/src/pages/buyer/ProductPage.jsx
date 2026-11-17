import { useEffect, useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  MapPin,
  Star,
  Shield,
  ShieldCheck,
  MessageSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  Lock,
  AlertCircle,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import api from '../../store/api/axios.js';
import Loader from '../../components/common/Loader.jsx';
import toast from 'react-hot-toast';
import { setCurrentOrder, updateOrderStatus } from '../../store/slices/order.slice.js';
import { emitOrderStatus } from '../../utils/orderEvents.js';

const ProductPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const dispatch = useDispatch();
  const { isAuthenticated, user } = useSelector((s) => s.auth);

  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [imgIdx, setImgIdx] = useState(0);
  const [placing, setPlacing] = useState(false);
  const [checkoutOrderId, setCheckoutOrderId] = useState(null);

  useEffect(() => {
    api
      .get(`/products/${id}`)
      .then(({ data }) => setProduct(data.data.product))
      .catch(() => {
        toast.error('Failed to retrieve listing.');
      })
      .finally(() => setLoading(false));
  }, [id]);

  useEffect(() => {
    const handleOrderStatus = (event) => {
      const { orderId, status, order } = event.detail || {};
      if (!checkoutOrderId || orderId !== checkoutOrderId || status !== 'funded') return;
      setPlacing(false);
      navigate(`/orders/${checkoutOrderId}`, { state: { order } });
    };

    window.addEventListener('escrowx:order-status', handleOrderStatus);
    return () => window.removeEventListener('escrowx:order-status', handleOrderStatus);
  }, [checkoutOrderId, navigate]);

  /* ── Buy Now with Razorpay Escrow Flow ── */
  const handleBuyNow = async () => {
    if (!isAuthenticated) return navigate('/login');
    if (product.seller?._id === user?._id) {
      return toast.error("You cannot purchase your own listing.");
    }

    setPlacing(true);
    try {
      // Step 1: Place Order
      const { data: orderData } = await api.post('/orders', {
        productId: product._id,
        deliveryMethod: 'shipping',
      });
      const orderId = orderData.data.order._id;
      setCheckoutOrderId(orderId);

      // Step 2: Create Razorpay Payment Order
      const { data: payData } = await api.post('/payments/create-order', {
        orderId,
      });
      const { razorpayOrderId, amount, currency, key } = payData.data;

      if (!window.Razorpay) {
        toast.error('Razorpay gateway failed to initialize. Please refresh the page.');
        setPlacing(false);
        return;
      }

      // Step 3: Open Razorpay modal
      const options = {
        key,
        amount,
        currency,
        order_id: razorpayOrderId,
        name: 'EscrowX Protocol',
        description: `Escrow Funding: ${product.title.slice(0, 30)}`,
        theme: { color: '#0F172A' },
        handler: async (response) => {
          setPlacing(true);
          try {
            const { data: verifyData } = await api.post('/payments/verify', response);
            const updatedOrder = verifyData.data?.order;
            if (updatedOrder?._id) {
              dispatch(setCurrentOrder(updatedOrder));
              dispatch(updateOrderStatus({ orderId: updatedOrder._id, status: updatedOrder.escrowStatus }));
              emitOrderStatus({ order: updatedOrder });
            }
            toast.success('Escrow funded! Capital locked until delivery verification.');
            navigate(`/orders/${orderId}`, { state: { order: updatedOrder } });
          } catch (err) {
            toast.error(err.response?.data?.message || 'Payment verification failed.');
          } finally {
            setPlacing(false);
          }
        },
        modal: {
          ondismiss: () => {
            toast.error('Checkout dismissed. Order remains pending in your account.');
            setPlacing(false);
            navigate(`/orders/${orderId}`);
          },
        },
      };

      new window.Razorpay(options).open();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to place order.');
      setPlacing(false);
    }
  };

  /* ── Initiate Direct Negotiation Chat ── */
  const handleChat = async () => {
    if (!isAuthenticated) return navigate('/login');
    if (product.seller?._id === user?._id) {
      return toast.error("You cannot chat with yourself.");
    }

    try {
      const { data } = await api.post('/chats/start', {
        recipientId: product.seller._id,
        productId: product._id,
      });
      navigate(`/chat/${data.data.chatId}`);
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to initiate secure chat.');
    }
  };

  if (loading) return <Loader text="Retrieving listing dossier..." fullPage={true} />;

  if (!product) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-md mx-auto my-12 shadow-sm">
        <AlertCircle className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <h3 className="text-base font-bold text-slate-900">Listing Not Located</h3>
        <p className="text-xs text-slate-500 mt-1 mb-5">
          This product may have been purchased, archived, or removed from the active ledger.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition"
        >
          Return to Marketplace
        </Link>
      </div>
    );
  }

  const imgs = product.images || [];
  const price = Number(product.price || 0);
  const platformFee = Math.round(price * 0.02);
  const sellerYield = price - platformFee;
  const isOwner = user?._id === product.seller?._id;
  const isAvailable = product.status === 'active';

  return (
    <div className="max-w-6xl mx-auto space-y-8">

      {/* Breadcrumb Navigation */}
      <nav className="flex items-center gap-2 text-xs text-slate-500 font-mono">
        <Link to="/" className="hover:text-slate-900 transition">Marketplace</Link>
        <span>/</span>
        <Link to={`/?category=${encodeURIComponent(product.category)}`} className="hover:text-slate-900 transition">
          {product.category}
        </Link>
        <span>/</span>
        <span className="text-slate-900 font-medium truncate max-w-xs">{product.title}</span>
      </nav>

      {/* Main Grid: Gallery & Purchase Dossier */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">

        {/* ── Left Column: High-Res Image Gallery (7 cols) ── */}
        <div className="lg:col-span-7 space-y-3">
          <div className="relative aspect-4/3 bg-slate-100 rounded-2xl border border-slate-200 overflow-hidden shadow-2xs">
            <img
              src={imgs[imgIdx]?.url || '/placeholder.png'}
              alt={product.title}
              className="w-full h-full object-cover"
              onError={(e) => {
                e.currentTarget.src = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=800&auto=format&fit=crop&q=60';
              }}
            />

            {/* Escrow Guarantee Badge Overlay */}
            <div className="absolute top-3 left-3">
              <span className="inline-flex items-center gap-1.5 bg-slate-900/90 backdrop-blur-xs text-white text-[11px] font-mono tracking-wider uppercase px-2.5 py-1 rounded-lg shadow-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Escrow Protected Listing
              </span>
            </div>

            {/* Next / Previous Controls */}
            {imgs.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setImgIdx((i) => (i - 1 + imgs.length) % imgs.length)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 backdrop-blur-xs border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-white shadow-xs transition"
                  aria-label="Previous image"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setImgIdx((i) => (i + 1) % imgs.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 backdrop-blur-xs border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-white shadow-xs transition"
                  aria-label="Next image"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

          {/* Thumbnails Row */}
          {imgs.length > 1 && (
            <div className="flex gap-2 overflow-x-auto pb-1 custom-scrollbar">
              {imgs.map((img, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setImgIdx(i)}
                  className={`w-16 h-16 rounded-xl overflow-hidden border-2 transition-all flex-shrink-0 ${
                    i === imgIdx ? 'border-slate-900 ring-2 ring-slate-900/20' : 'border-slate-200 opacity-70 hover:opacity-100'
                  }`}
                >
                  <img src={img.url} className="w-full h-full object-cover" alt="" />
                </button>
              ))}
            </div>
          )}

          {/* Description & AI Enhanced Highlights */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-2xs mt-6">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Item Dossier & Specification
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {product.description}
            </p>

            {/* AI Generated Overview (from Gemini API) */}
            {product.aiDescription && (
              <div className="p-4 bg-trust-50/60 border border-trust-200/80 rounded-xl space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-trust-800">
                  <Sparkles className="w-3.5 h-3.5 text-trust-600" />
                  Gemini AI Verified Summary
                </div>
                <p className="text-xs text-trust-900/80 leading-relaxed">
                  {product.aiDescription}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* ── Right Column: Financial Breakdown & Checkout (5 cols) ── */}
        <div className="lg:col-span-5 space-y-5">

          {/* Price & Primary Action Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-ledger-sm">
            <div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-[11px] font-semibold text-trust-700 uppercase tracking-wider">
                  {product.category}
                </span>
                <span className="capitalize px-2 py-0.5 rounded text-[11px] font-medium bg-slate-100 text-slate-700">
                  {product.condition?.replace('_', ' ')} Condition
                </span>
              </div>
              <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-1.5 leading-snug">
                {product.title}
              </h1>

              <div className="flex items-center gap-4 text-xs text-slate-500 mt-2">
                <span className="flex items-center gap-1 font-mono">
                  <Eye className="w-3.5 h-3.5 text-slate-400" /> {product.views || 0} views
                </span>
                {product.location?.city && (
                  <span className="flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-slate-400" /> {product.location.city}
                  </span>
                )}
              </div>
            </div>

            {/* Structured Financial Ledger Breakdown */}
            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Purchase Price</span>
                <span className="text-3xl font-extrabold text-slate-900 font-mono tabular-nums">
                  ₹{price.toLocaleString('en-IN')}
                </span>
              </div>

              {/* Settlement Fee Clarity */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs space-y-1.5 font-mono">
                <div className="flex justify-between text-slate-600">
                  <span>Gross Escrow Deposit:</span>
                  <span className="font-semibold text-slate-900">₹{price.toLocaleString('en-IN')}</span>
                </div>
                <div className="flex justify-between text-slate-500 text-[11px]">
                  <span>Protocol Fee (2%):</span>
                  <span>- ₹{platformFee.toLocaleString('en-IN')}</span>
                </div>
                <div className="pt-1 border-t border-slate-200 flex justify-between text-slate-700 font-semibold text-[11px]">
                  <span>Disbursed to Seller upon Release:</span>
                  <span className="text-emerald-700">₹{sellerYield.toLocaleString('en-IN')}</span>
                </div>
              </div>
            </div>

            {/* Escrow Guarantee Note */}
            <div className="flex items-start gap-3 p-3.5 bg-amber-50/70 border border-amber-200 rounded-xl text-xs text-amber-900">
              <Lock className="w-4 h-4 text-amber-700 flex-shrink-0 mt-0.5" />
              <div>
                <strong className="block font-semibold">100% Capital Protection</strong>
                <span>Funds remain protected in EscrowX. The seller is not paid until you verify physical delivery.</span>
              </div>
            </div>

            {/* Actions */}
            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                onClick={handleBuyNow}
                disabled={placing || !isAvailable || isOwner}
                className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {placing ? (
                  'Securing Order in Escrow...'
                ) : !isAvailable ? (
                  'Listing No Longer Active'
                ) : isOwner ? (
                  'Your Own Listing'
                ) : (
                  <>
                    <Lock className="w-4 h-4 text-emerald-400" /> Pay Securely with Escrow
                  </>
                )}
              </button>

              {!isOwner && (
                <button
                  type="button"
                  onClick={handleChat}
                  className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-white border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 hover:border-slate-300 transition"
                >
                  <MessageSquare className="w-4 h-4 text-slate-500" /> Negotiate / Chat with Seller
                </button>
              )}
            </div>
          </div>

          {/* Seller Trust Profile Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Verified Merchant Dossier
            </h4>
            <div className="flex items-center gap-3.5">
              <div className="w-11 h-11 rounded-xl bg-slate-900 text-white font-bold flex items-center justify-center text-sm shadow-xs">
                {product.seller?.name?.[0]?.toUpperCase() || 'S'}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-1.5">
                  <p className="font-bold text-slate-900 text-sm truncate">{product.seller?.name}</p>
                  <UserCheck className="w-3.5 h-3.5 text-trust-600" />
                </div>
                <div className="flex items-center gap-2 mt-0.5 text-xs text-slate-500">
                  <span className="flex items-center gap-1 text-amber-600 font-semibold font-mono">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {product.seller?.rating?.average?.toFixed(1) || '0.0'}
                  </span>
                  <span>({product.seller?.rating?.count || 0} reviews)</span>
                  <span>·</span>
                  <span>{product.seller?.totalSales || 0} sales</span>
                </div>
              </div>
            </div>

            <div className="pt-2 text-[11px] text-slate-500 border-t border-slate-100 flex items-center justify-between">
              <span>Account Type: <strong className="capitalize text-slate-700">{product.seller?.role || 'Seller'}</strong></span>
              <span className="font-mono text-emerald-700 font-medium">✓ Verified Identity</span>
            </div>
          </div>

          {/* Guarantees Box */}
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2 text-xs text-slate-600">
            <div className="flex items-center gap-2 text-slate-900 font-semibold text-xs">
              <Shield className="w-4 h-4 text-trust-600" />
              EscrowX Security Promises
            </div>
            <ul className="space-y-1 text-[11px] text-slate-500 list-disc list-inside">
              <li>Razorpay 256-bit payment verification</li>
              <li>7-day inspection period upon receipt</li>
              <li>Full refund rights if damaged or missing</li>
            </ul>
          </div>

        </div>

      </div>

    </div>
  );
};

export default ProductPage;
