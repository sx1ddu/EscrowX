import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  Upload,
  X,
  Sparkles,
  ArrowLeft,
} from 'lucide-react';
import api from '../../store/api/axios.js';
import toast from 'react-hot-toast';
import { CATEGORIES, CONDITIONS } from '../../constants/index.js';

const schema = z.object({
  title: z.string().min(5, 'Title must be at least 5 characters').max(100),
  description: z.string().min(20, 'Please provide at least 20 characters of detail').max(2000),
  price: z.coerce.number().min(1, 'Price must be at least ₹1'),
  category: z.string().min(1, 'Please select a catalog category'),
  condition: z.string().min(1, 'Please select item condition'),
  city: z.string().optional(),
  state: z.string().optional(),
  tags: z.string().optional(),
});

const CreateProduct = () => {
  const navigate = useNavigate();
  const [images, setImages] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [loading, setLoading] = useState(false);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { condition: 'good' },
  });

  const priceValue = watch('price') || 0;
  const numPrice = Number(priceValue) || 0;
  const platformFee = Math.round(numPrice * 0.02);
  const sellerYield = Math.max(0, numPrice - platformFee);

  const handleImages = (e) => {
    const files = Array.from(e.target.files || []);
    if (images.length + files.length > 5) {
      toast.error('Maximum 5 photos allowed per listing.');
      return;
    }

    const nextFiles = [...images, ...files].slice(0, 5);
    setImages(nextFiles);
    setPreviews(nextFiles.map((f) => URL.createObjectURL(f)));
  };

  const removeImage = (idx) => {
    setImages((prev) => prev.filter((_, i) => i !== idx));
    setPreviews((prev) => prev.filter((_, i) => i !== idx));
  };

  const onSubmit = async (data) => {
    if (images.length === 0) {
      return toast.error('Please upload at least 1 verified photograph.');
    }

    setLoading(true);
    try {
      const fd = new FormData();
      Object.entries(data).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') {
          fd.append(k, v);
        }
      });
      images.forEach((img) => fd.append('images', img));

      await api.post('/products', fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      toast.success('Listing published! Gemini AI generated enhanced copy.');
      navigate('/seller/listings');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create listing.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">

      {/* Header */}
      <div>
        <Link
          to="/seller/listings"
          className="inline-flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-900 font-mono mb-2 transition"
        >
          <ArrowLeft className="w-3.5 h-3.5" /> Back to My Listings
        </Link>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-trust-600" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Listing Registration
          </span>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          Publish New Escrow Listing
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Items will be protected by automated escrow payment locks and verified buyer delivery confirmation.
        </p>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-6">

        {/* ── 1. Image Upload Section ── */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
              Product Photography (Up to 5 Photos)
            </h2>
            <span className="text-[11px] font-mono text-slate-400">{images.length}/5 uploaded</span>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            {previews.map((src, idx) => (
              <div key={idx} className="relative aspect-square rounded-xl overflow-hidden border border-slate-200 bg-slate-100 group">
                <img src={src} className="w-full h-full object-cover" alt={`Preview ${idx + 1}`} />
                <button
                  type="button"
                  onClick={() => removeImage(idx)}
                  className="absolute top-1.5 right-1.5 w-6 h-6 rounded-full bg-red-600 text-white flex items-center justify-center shadow-xs hover:bg-red-700 transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}

            {previews.length < 5 && (
              <label className="aspect-square border-2 border-dashed border-slate-200 rounded-xl flex flex-col items-center justify-center p-3 text-center cursor-pointer hover:border-trust-600 hover:bg-slate-50/50 transition group">
                <Upload className="w-5 h-5 text-slate-400 group-hover:text-trust-600 transition" />
                <span className="text-[11px] font-semibold text-slate-700 mt-1">Add Image</span>
                <span className="text-[9px] text-slate-400 mt-0.5">PNG, JPG up to 10MB</span>
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  onChange={handleImages}
                  className="sr-only"
                />
              </label>
            )}
          </div>
        </div>

        {/* ── 2. Pricing & Financial Ledger Calculator ── */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
            Pricing & Escrow Settlement Breakdown
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Listing Price (₹) *
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-mono text-slate-400">₹</span>
                <input
                  {...register('price')}
                  type="number"
                  min={1}
                  step={1}
                  placeholder="5000"
                  className={`w-full pl-8 pr-3.5 py-2.5 border rounded-xl text-sm font-mono font-bold focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition ${
                    errors.price ? 'border-red-300 bg-red-50/20' : 'border-slate-200 bg-slate-50/50'
                  }`}
                />
              </div>
              {errors.price && <p className="text-[11px] text-red-600 mt-1">{errors.price.message}</p>}
            </div>

            {/* Real-time Settlement Calculator Box */}
            <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl font-mono text-xs space-y-1.5">
              <div className="flex justify-between text-slate-600">
                <span>Buyer Deposit Amount:</span>
                <span className="font-bold text-slate-900">₹{numPrice.toLocaleString('en-IN')}</span>
              </div>
              <div className="flex justify-between text-slate-500 text-[11px]">
                <span>Escrow Protocol Fee (2%):</span>
                <span>- ₹{platformFee.toLocaleString('en-IN')}</span>
              </div>
              <div className="pt-1 border-t border-slate-200 flex justify-between text-slate-900 font-bold">
                <span>Your Net Bank Payout:</span>
                <span className="text-emerald-700">₹{sellerYield.toLocaleString('en-IN')}</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── 3. Specification & Details ── */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
            Item Specifications
          </h2>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Listing Title *
            </label>
            <input
              {...register('title')}
              placeholder="e.g. Sony WH-1000XM5 Wireless Headphones (Midnight Blue)"
              className={`w-full px-3.5 py-2.5 border rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition ${
                errors.title ? 'border-red-300 bg-red-50/20' : 'border-slate-200 bg-slate-50/50'
              }`}
            />
            {errors.title && <p className="text-[11px] text-red-600 mt-1">{errors.title.message}</p>}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Category *
              </label>
              <select
                {...register('category')}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-trust-600"
              >
                <option value="">Select a category</option>
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              {errors.category && <p className="text-[11px] text-red-600 mt-1">{errors.category.message}</p>}
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Condition *
              </label>
              <select
                {...register('condition')}
                className="w-full px-3 py-2.5 border border-slate-200 rounded-xl text-xs bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-trust-600"
              >
                {CONDITIONS.map((c) => (
                  <option key={c} value={c} className="capitalize">
                    {c.replace('_', ' ')}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Detailed Description *
            </label>
            <textarea
              {...register('description')}
              rows={4}
              placeholder="Include accessories, purchase date, warranty details, and physical condition..."
              className={`w-full p-3.5 border rounded-xl text-xs focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition resize-none ${
                errors.description ? 'border-red-300 bg-red-50/20' : 'border-slate-200 bg-slate-50/50'
              }`}
            />
            {errors.description && <p className="text-[11px] text-red-600 mt-1">{errors.description.message}</p>}
            <p className="text-[11px] text-trust-700 flex items-center gap-1 mt-1">
              <Sparkles className="w-3.5 h-3.5" />
              Google Gemini AI will synthesize an enhanced buyer overview automatically upon publishing.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Origin City
              </label>
              <input
                {...register('city')}
                placeholder="e.g. Mumbai, Bangalore"
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-trust-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
                Search Tags (comma-separated)
              </label>
              <input
                {...register('tags')}
                placeholder="audio, wireless, noise-cancelling"
                className="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs bg-slate-50/50 focus:outline-none focus:ring-2 focus:ring-trust-600"
              />
            </div>
          </div>
        </div>

        {/* Submit Button */}
        <button
          type="submit"
          disabled={loading}
          className="w-full py-3.5 px-6 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs flex items-center justify-center gap-2 disabled:opacity-50"
        >
          {loading ? (
            'Uploading & Verifying Listing...'
          ) : (
            <>
              <Sparkles className="w-4 h-4 text-emerald-400" />
              Publish Verified Escrow Listing
            </>
          )}
        </button>

      </form>

    </div>
  );
};

export default CreateProduct;
