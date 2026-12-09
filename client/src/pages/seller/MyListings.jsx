import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Eye, Trash2, Package, Search, Pause, Play } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { formatPaise } from '../../utils/money.js';
import Loader from '../../components/common/Loader.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import Modal from '../../components/common/Modal.jsx';

const statusBadges = {
  active: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  sold: 'bg-blue-50 text-blue-800 border-blue-200',
  paused: 'bg-amber-50 text-amber-800 border-amber-200',
  deleted: 'bg-red-50 text-red-800 border-red-200',
};

const MyListings = () => {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState(null);

  const queryParams = {
    seller: 'me',
    page,
    limit: 20,
    ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
  };

  const { data, isLoading } = useQuery({
    queryKey: queryKeys.products.myListings(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.PRODUCTS.LIST, { params: queryParams });
      return res?.data || res;
    },
  });

  const products = data?.products || [];
  const totalPages = data?.totalPages || 1;

  const toggleStatus = async (product) => {
    const nextStatus = product.status === 'active' ? 'paused' : 'active';
    setTogglingId(product._id);
    try {
      await api.patch(ENDPOINTS.PRODUCTS.STATUS(product._id), { status: nextStatus });
      toast.success(`Listing ${nextStatus === 'paused' ? 'paused' : 'activated'}.`);
      qc.invalidateQueries({ queryKey: queryKeys.products.all });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Unable to update listing status.');
    } finally {
      setTogglingId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await api.delete(ENDPOINTS.PRODUCTS.DETAIL(deleteId));
      toast.success('Listing deleted.');
      setDeleteId(null);
      qc.invalidateQueries({ queryKey: queryKeys.products.all });
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to delete listing.');
    } finally {
      setDeleting(false);
    }
  };

  const filteredProducts = products.filter((p) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return p.title?.toLowerCase().includes(q) || p.category?.toLowerCase().includes(q);
  });

  if (isLoading) return <Loader text="Loading merchant catalog..." fullPage={true} />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Merchant Catalog
          </span>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">My Listings</h1>
        </div>
        <Link
          to="/seller/listings/new"
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition"
        >
          <Plus className="w-4 h-4" /> Create Listing
        </Link>
      </div>

      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {['all', 'active', 'paused', 'sold'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStatusFilter(st);
                setPage(1);
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize ${
                statusFilter === st ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter current page..."
            className="w-full pl-8 pr-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50"
          />
        </div>
      </div>

      {filteredProducts.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No listings found"
          description="Create a verified product listing to start selling with escrow protection."
          action={
            <Link to="/seller/listings/new" className="px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold">
              Publish First Listing
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredProducts.map((p) => (
            <div key={p._id} className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <img
                  src={p.images?.[0]?.url || '/placeholder.png'}
                  alt={p.title}
                  className="w-14 h-14 rounded-xl object-cover bg-slate-100 border border-slate-200 flex-shrink-0"
                  onError={(e) => {
                    e.currentTarget.src = 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=200&auto=format&fit=crop&q=60';
                  }}
                />
                <div className="min-w-0">
                  <Link to={`/products/${p._id}`} className="text-sm font-bold text-slate-900 hover:text-trust-700 truncate block">
                    {p.title}
                  </Link>
                  <div className="flex items-center gap-2 text-xs font-mono text-slate-500 mt-1">
                    <span className="font-bold text-slate-900">{formatPaise(p.priceInPaise)}</span>
                    <span>·</span>
                    <span className={`px-2 py-0.5 rounded border text-[10px] uppercase ${statusBadges[p.status] || ''}`}>
                      {p.status}
                    </span>
                    <span className="inline-flex items-center gap-1"><Eye className="w-3 h-3" /> {p.views || 0}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {['active', 'paused'].includes(p.status) && (
                  <button
                    type="button"
                    disabled={togglingId === p._id}
                    onClick={() => toggleStatus(p)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {p.status === 'active' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    {p.status === 'active' ? 'Pause' : 'Activate'}
                  </button>
                )}
                {p.status !== 'sold' && (
                  <button
                    type="button"
                    onClick={() => setDeleteId(p._id)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-semibold hover:bg-red-100"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete
                  </button>
                )}
              </div>
            </div>
          ))}

          {totalPages > 1 && (
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs disabled:opacity-40"
              >
                Prev
              </button>
              <span className="px-2 py-1.5 text-xs font-mono text-slate-500">Page {page} / {totalPages}</span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs disabled:opacity-40"
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}

      <Modal
        isOpen={Boolean(deleteId)}
        onClose={() => !deleting && setDeleteId(null)}
        title="Delete Listing"
        subtitle="Are you sure you want to remove this product from the marketplace?"
      >
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setDeleteId(null)} className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-semibold">
            Cancel
          </button>
          <button type="button" onClick={confirmDelete} disabled={deleting} className="px-4 py-2 bg-red-600 text-white rounded-xl text-xs font-semibold">
            {deleting ? 'Deleting...' : 'Confirm Delete'}
          </button>
        </div>
      </Modal>
    </div>
  );
};

export default MyListings;
