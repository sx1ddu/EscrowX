import { useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, Link } from 'react-router-dom';
import { Upload, X, Sparkles, ArrowLeft } from 'lucide-react';
import toast from 'react-hot-toast';
import { useQueryClient } from '@tanstack/react-query';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { CATEGORIES, CONDITIONS } from '../../constants/index.js';
import { formatPaise } from '../../utils/money.js';
import MoneyInput from '../../components/finance/MoneyInput.jsx';

const schema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(100),
  description: z.string().trim().min(10, 'Please provide at least 10 characters of detail').max(2000),
  priceInPaise: z.number().int().min(100, 'Minimum listing price is ₹1.00').max(1_000_000_000),
  category: z.enum(CATEGORIES, { errorMap: () => ({ message: 'Select a category' }) }),
  condition: z.enum(CONDITIONS),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(100).optional(),
  pincode: z.string().trim().max(20).optional(),
  tags: z.string().max(500).optional(),
});

const CreateProduct = () => {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [images, setImages] = useState([]);
  const [previews, setPreviews] = useState([]);
  const [generateAiDescription, setGenerateAiDescription] = useState(true);
  const [loading, setLoading] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: { condition: 'good', category: 'Electronics', priceInPaise: null },
  });

  const priceInPaise = watch('priceInPaise') || 0;
  const platformFeeInPaise = Math.floor((priceInPaise * 200) / 10000);
  const sellerYieldInPaise = Math.max(0, priceInPaise - platformFeeInPaise);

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
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('title', data.title);
      fd.append('description', data.description);
      fd.append('priceInPaise', String(data.priceInPaise));
      fd.append('category', data.category);
      fd.append('condition', data.condition);
      if (data.city) fd.append('city', data.city);
      if (data.state) fd.append('state', data.state);
      if (data.pincode) fd.append('pincode', data.pincode);
      if (data.tags) fd.append('tags', data.tags);
      fd.append('generateAiDescription', generateAiDescription ? 'true' : 'false');
      images.forEach((img) => fd.append('images', img));

      await api.post(ENDPOINTS.PRODUCTS.LIST, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      await qc.invalidateQueries({ queryKey: queryKeys.products.all });
      toast.success('Listing published to escrow catalog.');
      navigate('/seller/listings');
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to create listing.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <Link to="/seller/listings" className="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900 mb-1">
            <ArrowLeft className="w-3.5 h-3.5" /> Back to Listings
          </Link>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight">Publish Escrow Listing</h1>
          <p className="text-xs text-slate-500 mt-0.5">All prices are stored and settled in exact integer paise.</p>
        </div>
      </div>

      <form onSubmit={handleSubmit(onSubmit)} className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-ledger-sm">
        <div>
          <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
            Product Title
          </label>
          <input
            type="text"
            {...register('title')}
            placeholder="e.g. Apple MacBook Pro M3 14-inch"
            className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          />
          {errors.title && <p className="text-[11px] text-red-600 mt-1">{errors.title.message}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <Controller
            control={control}
            name="priceInPaise"
            render={({ field }) => (
              <MoneyInput
                label="Listing Price (₹)"
                valueInPaise={field.value}
                onChangePaise={field.onChange}
                error={errors.priceInPaise?.message}
                required
              />
            )}
          />

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Category
            </label>
            <select {...register('category')} className="w-full px-3 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl">
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Condition
            </label>
            <select {...register('condition')} className="w-full px-3 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl capitalize">
              {CONDITIONS.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>
        </div>

        {priceInPaise > 0 && (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono flex flex-wrap items-center justify-between gap-2">
            <span>Buyer Pays: <strong>{formatPaise(priceInPaise)}</strong></span>
            <span>Platform Fee (2%): <strong>{formatPaise(platformFeeInPaise)}</strong></span>
            <span className="text-emerald-700">Your Net Settlement: <strong>{formatPaise(sellerYieldInPaise)}</strong></span>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
            Detailed Description
          </label>
          <textarea
            rows={4}
            {...register('description')}
            placeholder="Describe serial verification, included accessories, cosmetic state, and warranty..."
            className="w-full px-3.5 py-2.5 text-xs bg-slate-50 border border-slate-200 rounded-xl"
          />
          {errors.description && <p className="text-[11px] text-red-600 mt-1">{errors.description.message}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <input type="text" placeholder="City" {...register('city')} className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl" />
          <input type="text" placeholder="State" {...register('state')} className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl" />
          <input type="text" placeholder="Tags (comma-separated)" {...register('tags')} className="px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-xl" />
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
          <input
            type="checkbox"
            checked={generateAiDescription}
            onChange={(e) => setGenerateAiDescription(e.target.checked)}
            className="rounded border-slate-300"
          />
          <Sparkles className="w-3.5 h-3.5 text-trust-600" />
          <span>Generate AI product summary asynchronously after publish</span>
        </label>

        <div>
          <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-2">
            Photographs (up to 5)
          </label>
          <div className="flex flex-wrap gap-3">
            {previews.map((src, idx) => (
              <div key={idx} className="relative w-20 h-20 rounded-xl overflow-hidden border border-slate-200">
                <img src={src} alt="Preview" className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => removeImage(idx)}
                  className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-900/80 text-white flex items-center justify-center"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
            {images.length < 5 && (
              <label className="w-20 h-20 rounded-xl border-2 border-dashed border-slate-300 flex flex-col items-center justify-center text-slate-400 hover:border-trust-500 hover:text-trust-600 cursor-pointer">
                <Upload className="w-4 h-4" />
                <span className="text-[10px] mt-1">Add</span>
                <input type="file" multiple accept="image/*" onChange={handleImages} className="sr-only" />
              </label>
            )}
          </div>
        </div>

        <div className="flex justify-end gap-3 pt-2 border-t border-slate-100">
          <Link to="/seller/listings" className="px-4 py-2.5 border border-slate-200 rounded-xl text-xs font-semibold text-slate-700">
            Cancel
          </Link>
          <button
            type="submit"
            disabled={loading}
            className="px-6 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-trust-700 disabled:opacity-50 transition"
          >
            {loading ? 'Publishing Listing...' : 'Publish Listing'}
          </button>
        </div>
      </form>
    </div>
  );
};

export default CreateProduct;
