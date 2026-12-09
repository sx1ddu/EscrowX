import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2, Package } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import Loader from '../../components/common/Loader.jsx';
import PaginationBar from '../../components/ui/PaginationBar.jsx';

const AdminProducts = () => {
  const qc = useQueryClient();
  const [statusFilter, setStatusFilter] = useState('');
  const [cursorStack, setCursorStack] = useState([]);
  const [deletingId, setDeletingId] = useState(null);

  const currentCursor = cursorStack[cursorStack.length - 1];
  const queryParams = {
    limit: 20,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(currentCursor ? { cursor: currentCursor } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.admin.products(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.ADMIN.PRODUCTS, { params: queryParams });
      return res?.data || res;
    },
  });

  const products = data?.products || [];
  const nextCursor = data?.nextCursor || null;

  const handleTakedown = async (id) => {
    setDeletingId(id);
    try {
      await api.delete(ENDPOINTS.PRODUCTS.DETAIL(id));
      toast.success('Listing removed from catalog.');
      await qc.invalidateQueries({ queryKey: ['admin', 'products'] });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to remove listing.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-red-600 font-bold">
            Catalog Governance
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Product Moderation
          </h1>
        </div>
        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setCursorStack([]);
          }}
          className="px-3 py-2 border border-slate-200 rounded-xl text-xs bg-white"
        >
          <option value="">All Statuses</option>
          <option value="active">Active</option>
          <option value="paused">Paused</option>
          <option value="sold">Sold</option>
          <option value="deleted">Deleted</option>
        </select>
      </div>

      {isLoading ? (
        <Loader text="Loading catalog records..." />
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
          {products.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              <Package className="w-8 h-8 text-slate-300 mx-auto mb-2" />
              No listings match this filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {products.map((p) => (
                <div key={p._id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <Link to={`/products/${p._id}`} className="text-xs font-bold text-slate-900 hover:text-trust-700">
                      {p.title}
                    </Link>
                    <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                      {formatPaise(p.priceInPaise)} · {p.status} · Seller: {p.seller?.name || 'Unknown'}
                    </p>
                  </div>

                  {p.status !== 'deleted' && p.status !== 'sold' && (
                    <button
                      type="button"
                      disabled={deletingId === p._id}
                      onClick={() => handleTakedown(p._id)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {deletingId === p._id ? 'Removing...' : 'Takedown'}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          <PaginationBar
            hasPrev={cursorStack.length > 0}
            hasNext={Boolean(nextCursor)}
            count={products.length}
            onPrev={() => setCursorStack((s) => s.slice(0, -1))}
            onNext={() => nextCursor && setCursorStack((s) => [...s, nextCursor])}
          />
        </div>
      )}
    </div>
  );
};

export default AdminProducts;
