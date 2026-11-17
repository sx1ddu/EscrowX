import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Package, Search, Trash2, ExternalLink } from 'lucide-react';
import api from '../../store/api/axios.js';
import Loader from '../../components/common/Loader.jsx';
import Modal from '../../components/common/Modal.jsx';
import toast from 'react-hot-toast';

const AdminProducts = () => {
  const [products, setProducts] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Deletion modal
  const [deleteId, setDeleteId] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    api
      .get('/products', { params: { limit: 50, search } })
      .then(({ data }) => setProducts(data.data?.products || []))
      .catch(() => setProducts([]))
      .finally(() => setLoading(false));
  }, [search]);

  const confirmDelete = async () => {
    if (!deleteId) return;
    setDeleting(true);
    try {
      await api.delete(`/products/${deleteId}`);
      setProducts((items) => items.filter((item) => item._id !== deleteId));
      toast.success('Listing administratively removed.');
      setDeleteId(null);
    } catch {
      toast.error('Failed to delete product.');
    } finally {
      setDeleting(false);
    }
  };

  if (loading) return <Loader text="Loading catalog moderation registry..." fullPage={true} />;

  return (
    <div className="space-y-6">

      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-red-600" />
          <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
            Catalog Governance
          </span>
        </div>
        <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
          Marketplace Moderation & Governance
        </h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Monitor active merchant listings, verify product compliance, and perform regulatory takedowns.
        </p>
      </div>

      {/* Search Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
        <div className="relative max-w-md">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search catalog by title, merchant, or category..."
            className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600 transition"
          />
        </div>
      </div>

      {/* Products Table */}
      {products.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-12 text-center shadow-2xs">
          <Package className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-900">No Listings Located</h3>
          <p className="text-xs text-slate-500 mt-1">No products match your moderation query.</p>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 font-mono text-[11px] uppercase tracking-wider">
                  <th className="py-3.5 px-4 sm:px-6">Product Details</th>
                  <th className="py-3.5 px-4">Merchant Entity</th>
                  <th className="py-3.5 px-4 font-mono">Price (INR)</th>
                  <th className="py-3.5 px-4">Catalog Status</th>
                  <th className="py-3.5 px-4 sm:px-6 text-right">Moderation Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700">
                {products.map((product) => {
                  const img = product.images?.[0]?.url || '/placeholder.png';
                  const price = Number(product.price || 0);

                  return (
                    <tr key={product._id} className="hover:bg-slate-50/80 transition">
                      <td className="py-3.5 px-4 sm:px-6">
                        <div className="flex items-center gap-3">
                          <img
                            src={img}
                            alt=""
                            className="w-11 h-11 rounded-lg object-cover bg-slate-100 border border-slate-200 flex-shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-slate-900 truncate max-w-xs">{product.title}</p>
                            <p className="text-[11px] text-slate-400 capitalize mt-0.5">
                              {product.category} · {product.condition?.replace('_', ' ')}
                            </p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-semibold text-slate-800">
                        {product.seller?.name || 'Unknown Merchant'}
                      </td>

                      <td className="py-3.5 px-4 font-mono font-bold text-slate-900 tabular-nums">
                        ₹{price.toLocaleString('en-IN')}
                      </td>

                      <td className="py-3.5 px-4">
                        <span className="inline-flex items-center px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase tracking-wider bg-emerald-50 text-emerald-800 border-emerald-200">
                          {product.status || 'active'}
                        </span>
                      </td>

                      <td className="py-3.5 px-4 sm:px-6 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <Link
                            to={`/products/${product._id}`}
                            className="p-1.5 text-slate-400 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
                            title="Inspect product in marketplace"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setDeleteId(product._id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition"
                            title="Regulatory Takedown"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ── MODAL: CONFIRM TAKEDOWN ── */}
      <Modal
        isOpen={!!deleteId}
        onClose={() => !deleting && setDeleteId(null)}
        title="Execute Administrative Takedown"
        subtitle={`Listing ID: #${deleteId?.slice(-8)}`}
      >
        <div className="space-y-4">
          <p className="text-xs text-slate-600 leading-relaxed">
            Are you sure you want to administratively soft-delete this listing? The product will be marked as deleted and immediately hidden from the public catalog.
          </p>

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setDeleteId(null)}
              disabled={deleting}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={deleting}
              className="px-5 py-2 bg-red-600 text-white rounded-xl text-xs font-semibold hover:bg-red-700 transition disabled:opacity-50"
            >
              {deleting ? 'Executing Takedown...' : 'Confirm Regulatory Takedown'}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  );
};

export default AdminProducts;
