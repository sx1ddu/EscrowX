import { Link } from 'react-router-dom';
import { MapPin, Star, ShieldCheck } from 'lucide-react';
import { formatPaise } from '../../utils/money.js';

const ProductCard = ({ product }) => {
  const priceInPaise = Number(product.priceInPaise ?? (product.price != null ? Math.round(Number(product.price) * 100) : 0));
  const rating = Number(product.seller?.rating?.average || 0);
  const reviewsCount = product.seller?.rating?.count || 0;
  const condition = product.condition || 'good';
  const category = product.category || 'Item';
  const city = product.location?.city || 'India';
  const imageUrl = product.images?.[0]?.url || '/placeholder.png';

  const conditionLabels = {
    new: 'Brand New',
    'like-new': 'Like New',
    like_new: 'Like New',
    good: 'Good Condition',
    fair: 'Fair Condition',
  };

  return (
    <Link
      to={`/products/${product._id}`}
      className="group flex flex-col bg-white rounded-xl border border-slate-200 overflow-hidden hover:border-slate-300 hover:shadow-ledger-md transition-all duration-200"
    >
      {/* Product Image Frame */}
      <div className="relative aspect-4/3 overflow-hidden bg-slate-100">
        <img
          src={imageUrl}
          alt={product.title}
          loading="lazy"
          className="w-full h-full object-cover group-hover:scale-102 transition-transform duration-300"
          onError={(e) => {
            e.currentTarget.src = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=600&auto=format&fit=crop&q=60';
          }}
        />
        {/* Floating Escrow Guarantee Seal */}
        <div className="absolute top-2.5 left-2.5">
          <span className="inline-flex items-center gap-1 bg-slate-900/85 backdrop-blur-xs text-white text-[10px] font-medium tracking-wide uppercase px-2 py-0.5 rounded shadow-xs">
            <ShieldCheck className="w-3 h-3 text-emerald-400" />
            Escrow Guard
          </span>
        </div>
        {/* Condition Tag */}
        <div className="absolute bottom-2.5 right-2.5">
          <span className="bg-white/95 backdrop-blur-xs text-slate-700 text-[10px] font-medium px-2 py-0.5 rounded shadow-2xs border border-slate-200/60">
            {conditionLabels[condition] || condition}
          </span>
        </div>
      </div>

      {/* Content */}
      <div className="p-4 flex flex-col flex-1 justify-between gap-3">
        <div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-[11px] font-semibold text-trust-700 uppercase tracking-wider">
              {category}
            </span>
            <div className="flex items-center gap-1 text-[11px] font-medium text-slate-600">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              <span>{rating > 0 ? rating.toFixed(1) : 'New'}</span>
              {reviewsCount > 0 && <span className="text-slate-400">({reviewsCount})</span>}
            </div>
          </div>

          <h3 className="font-semibold text-slate-900 mt-1.5 text-sm line-clamp-2 group-hover:text-trust-700 transition-colors">
            {product.title}
          </h3>
        </div>

        <div className="pt-3 border-t border-slate-100 flex items-baseline justify-between gap-2">
          <div>
            <span className="text-[10px] text-slate-400 uppercase tracking-wider block font-medium">Price</span>
            <p className="text-lg font-bold text-slate-900 font-mono tabular-nums leading-none mt-0.5">
              {formatPaise(priceInPaise)}
            </p>
          </div>

          <div className="flex items-center gap-1 text-[11px] text-slate-500 truncate max-w-[120px]">
            <MapPin className="w-3 h-3 flex-shrink-0 text-slate-400" />
            <span className="truncate">{city}</span>
          </div>
        </div>
      </div>
    </Link>
  );
};

export default ProductCard;
