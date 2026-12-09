import { useState } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useSelector } from 'react-redux';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MapPin,
  Star,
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
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import { usePaymentFlow } from '../../features/payments/usePaymentFlow.js';
import Loader from '../../components/common/Loader.jsx';

const ProductPage = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, sessionStatus } = useSelector((s) => s.session);
  const isAuthenticated = sessionStatus === 'authenticated' && Boolean(user);

  const [imgIdx, setImgIdx] = useState(0);
  const [deliveryMethod, setDeliveryMethod] = useState('shipping');
  const [address, setAddress] = useState({ street: '', city: '', state: '', pincode: '' });
  const [notes, setNotes] = useState('');
  const [creatingOrder, setCreatingOrder] = useState(false);

  const { data: product, isLoading: loading } = useQuery({
    queryKey: queryKeys.products.detail(id),
    queryFn: async () => {
      const { data } = await api.get(ENDPOINTS.PRODUCTS.DETAIL(id));
      return data?.data?.product || null;
    },
  });

  const { status: payStatus, message: payMessage, startPayment } = usePaymentFlow({
    onFunded: (order) => {
      qc.invalidateQueries({ queryKey: queryKeys.products.detail(id) });
      qc.invalidateQueries({ queryKey: queryKeys.orders.all });
      toast.success('Escrow funded! Capital locked until delivery confirmation.');
      if (order?._id) {
        navigate(`/orders/${order._id}`);
      }
    },
    onError: (msg) => {
      toast.error(msg);
    },
  });

  const handleBuyNow = async (e) => {
    e?.preventDefault();
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    const uid = String(user?._id || user?.id || '');
    const sellerId = String(product?.seller?._id || product?.seller || '');
    if (uid && sellerId === uid) {
      toast.error('You cannot purchase your own listing.');
      return;
    }

    if (deliveryMethod === 'shipping') {
      if (!address.city.trim() || !address.state.trim() || !/^\d{6}$/.test(address.pincode.trim())) {
        toast.error('Please enter a valid shipping city, state, and 6-digit pincode.');
        return;
      }
    }

    setCreatingOrder(true);
    let createdOrderId = null;
    try {
      const payload = {
        productId: product._id,
        deliveryMethod,
        ...(deliveryMethod === 'shipping'
          ? {
              address: {
                ...(address.street.trim() ? { street: address.street.trim() } : {}),
                city: address.city.trim(),
                state: address.state.trim(),
                pincode: address.pincode.trim(),
              },
            }
          : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
      };
      const { data } = await api.post(ENDPOINTS.ORDERS.CREATE, payload);
      const order = data?.data?.order;
      createdOrderId = order?._id;
      if (!createdOrderId) throw new Error('Order creation did not return an order ID.');

      await startPayment({
        orderId: createdOrderId,
        user,
        description: `Escrow Funding: ${product.title.slice(0, 30)}`,
      });

      // Whatever happened at checkout (funded, still confirming, dismissed or
      // failed), the order page is where the buyer can see its true status and
      // retry payment or cancel the reservation.
      navigate(`/orders/${createdOrderId}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || err?.message || 'Failed to place order.');
      if (createdOrderId) navigate(`/orders/${createdOrderId}`);
    } finally {
      setCreatingOrder(false);
    }
  };

  const handleChat = async () => {
    if (!isAuthenticated) {
      navigate('/login');
      return;
    }
    const uid = String(user?._id || user?.id || '');
    if (String(product?.seller?._id) === uid) {
      toast.error('You cannot chat with yourself.');
      return;
    }

    try {
      const { data } = await api.post(ENDPOINTS.CHATS.START, {
        recipientId: product.seller._id,
        productId: product._id,
      });
      navigate(`/chat/${data.data.chatId}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to initiate chat.');
    }
  };

  if (loading) return <Loader text="Retrieving listing dossier..." fullPage={true} />;

  if (!product) {
    return (
      <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center max-w-md mx-auto my-12 shadow-sm">
        <AlertCircle className="w-10 h-10 text-slate-300 mx-auto mb-3" />
        <h3 className="text-base font-bold text-slate-900">Listing Not Located</h3>
        <p className="text-xs text-slate-500 mt-1 mb-5">
          This listing may have been sold, paused, or removed from the catalog.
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
  const priceInPaise = Number(product.priceInPaise ?? 0);
  const feeBps = Number(product.feeBps ?? 200);
  const platformFeeInPaise = Math.floor((priceInPaise * feeBps) / 10000);
  const sellerYieldInPaise = priceInPaise - platformFeeInPaise;
  const uid = String(user?._id || user?.id || '');
  const isOwner = Boolean(uid && product.seller?._id && String(product.seller._id) === uid);
  const isAvailable = product.status === 'active';
  const busy = creatingOrder || ['creating', 'verifying', 'polling'].includes(payStatus);

  return (
    <div className="max-w-6xl mx-auto space-y-8">
      <nav className="flex items-center gap-2 text-xs text-slate-500 font-mono">
        <Link to="/" className="hover:text-slate-900 transition">Marketplace</Link>
        <span>/</span>
        <Link to={`/?category=${encodeURIComponent(product.category)}`} className="hover:text-slate-900 transition">
          {product.category}
        </Link>
        <span>/</span>
        <span className="text-slate-900 font-medium truncate max-w-xs">{product.title}</span>
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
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
            <div className="absolute top-3 left-3">
              <span className="inline-flex items-center gap-1.5 bg-slate-900/90 backdrop-blur-xs text-white text-[11px] font-mono tracking-wider uppercase px-2.5 py-1 rounded-lg shadow-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                Escrow Protected Listing
              </span>
            </div>
            {imgs.length > 1 && (
              <>
                <button
                  type="button"
                  onClick={() => setImgIdx((i) => (i - 1 + imgs.length) % imgs.length)}
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-white shadow-xs transition"
                  aria-label="Previous image"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setImgIdx((i) => (i + 1) % imgs.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-white/90 border border-slate-200 flex items-center justify-center text-slate-700 hover:bg-white shadow-xs transition"
                  aria-label="Next image"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </>
            )}
          </div>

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

          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-2xs mt-6">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Item Dossier & Specification
            </h3>
            <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">
              {product.description}
            </p>
            {product.aiDescription && (
              <div className="p-4 bg-trust-50/60 border border-trust-200/80 rounded-xl space-y-1.5">
                <div className="flex items-center gap-1.5 text-xs font-bold text-trust-800">
                  <Sparkles className="w-3.5 h-3.5 text-trust-600" />
                  AI Product Overview
                </div>
                <p className="text-xs text-trust-900/80 leading-relaxed">
                  {product.aiDescription}
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 space-y-5">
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

            <div className="pt-4 border-t border-slate-100 space-y-2.5">
              <div className="flex items-baseline justify-between">
                <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Total Purchase Price</span>
                <span className="text-3xl font-extrabold text-slate-900 font-mono tabular-nums">
                  {formatPaise(priceInPaise)}
                </span>
              </div>

              <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-xs space-y-1.5 font-mono">
                <div className="flex justify-between text-slate-600">
                  <span>Gross Escrow Deposit:</span>
                  <span className="font-semibold text-slate-900">{formatPaise(priceInPaise)}</span>
                </div>
                <div className="flex justify-between text-slate-500">
                  <span>Platform Fee ({(feeBps / 100).toFixed(1)}%):</span>
                  <span>{formatPaise(platformFeeInPaise)}</span>
                </div>
                <div className="flex justify-between text-slate-500 border-t border-slate-200 pt-1.5">
                  <span>Seller Net Payout on Release:</span>
                  <span className="font-semibold text-emerald-700">{formatPaise(sellerYieldInPaise)}</span>
                </div>
              </div>
            </div>

            {isAvailable && !isOwner && (
              <form onSubmit={handleBuyNow} className="space-y-3 pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-600 mb-1">
                    Delivery Method
                  </label>
                  <select
                    value={deliveryMethod}
                    onChange={(e) => setDeliveryMethod(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-trust-600/20"
                  >
                    <option value="shipping">Courier Shipping</option>
                    <option value="pickup">In-Person Pickup</option>
                    <option value="digital">Digital Transfer</option>
                  </select>
                </div>

                {deliveryMethod === 'shipping' && (
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Street address (optional)"
                      value={address.street}
                      onChange={(e) => setAddress((a) => ({ ...a, street: e.target.value }))}
                      className="col-span-2 px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                    />
                    <input
                      type="text"
                      required
                      placeholder="City"
                      value={address.city}
                      onChange={(e) => setAddress((a) => ({ ...a, city: e.target.value }))}
                      className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                    />
                    <input
                      type="text"
                      required
                      placeholder="State"
                      value={address.state}
                      onChange={(e) => setAddress((a) => ({ ...a, state: e.target.value }))}
                      className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                    />
                    <input
                      type="text"
                      required
                      pattern="\d{6}"
                      maxLength={6}
                      placeholder="6-digit Pincode"
                      value={address.pincode}
                      onChange={(e) => setAddress((a) => ({ ...a, pincode: e.target.value }))}
                      className="col-span-2 px-3 py-2 text-xs font-mono bg-slate-50 border border-slate-200 rounded-xl"
                    />
                  </div>
                )}

                <input
                  type="text"
                  placeholder="Order notes for seller (optional)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl"
                />

                {payMessage && (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                    {payMessage}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-2 py-3 px-4 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-trust-700 disabled:opacity-50 transition shadow-xs"
                >
                  <Lock className="w-4 h-4" />
                  {busy ? 'Processing Escrow Checkout...' : `Reserve & Pay ${formatPaise(priceInPaise)}`}
                </button>
              </form>
            )}

            {!isAvailable && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 font-medium">
                This listing is currently <span className="font-mono uppercase">{product.status}</span> and unavailable for new orders.
              </div>
            )}

            {isOwner && (
              <div className="p-3 rounded-xl bg-slate-100 border border-slate-200 text-xs text-slate-700">
                You own this listing. Manage it from your{' '}
                <Link to="/seller/listings" className="font-semibold text-trust-700 underline">
                  Seller Listings
                </Link>.
              </div>
            )}

            {!isOwner && product.seller?._id && (
              <button
                type="button"
                onClick={handleChat}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                <MessageSquare className="w-4 h-4 text-trust-600" />
                Message Seller Directly
              </button>
            )}
          </div>

          {product.seller && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-white font-bold text-sm flex items-center justify-center">
                    {product.seller.name?.[0]?.toUpperCase() || 'S'}
                  </div>
                  <div>
                    <p className="text-sm font-bold text-slate-900">{product.seller.name}</p>
                    <p className="text-[11px] text-slate-500 font-mono flex items-center gap-1">
                      <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                      {product.seller.rating?.average ? Number(product.seller.rating.average).toFixed(1) : 'New'}
                      <span>· {product.seller.totalSales || 0} completed sales</span>
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 text-[10px] font-mono bg-emerald-50 text-emerald-700 px-2 py-1 rounded-md border border-emerald-200">
                  <UserCheck className="w-3 h-3" /> Verified
                </span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ProductPage;
