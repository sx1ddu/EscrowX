import { useState } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { Link } from 'react-router-dom';
import {
  Mail,
  Star,
  ShoppingBag,
  ShieldCheck,
  Calendar,
  Edit3,
  MapPin,
  CheckCircle2,
  ArrowRight,
  Upload,
} from 'lucide-react';
import api from '../../store/api/axios.js';
import toast from 'react-hot-toast';
import { setUser } from '../../store/slices/auth.slice.js';
import Modal from '../../components/common/Modal.jsx';

const ProfilePage = () => {
  const dispatch = useDispatch();
  const { user } = useSelector((s) => s.auth);

  const [isEditing, setIsEditing] = useState(false);
  const [name, setName] = useState(user?.name || '');
  const [bio, setBio] = useState(user?.bio || '');
  const [address, setAddress] = useState(user?.address || '');
  const [avatarFile, setAvatarFile] = useState(null);
  const [avatarPreview, setAvatarPreview] = useState(null);
  const [saving, setSaving] = useState(false);

  const handleAvatarChange = (e) => {
    const file = e.target.files?.[0];
    if (file) {
      setAvatarFile(file);
      setAvatarPreview(URL.createObjectURL(file));
    }
  };

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const formData = new FormData();
      formData.append('name', name.trim());
      if (bio.trim()) formData.append('bio', bio.trim());
      if (address.trim()) formData.append('address', address.trim());
      if (avatarFile) formData.append('avatar', avatarFile);

      const { data } = await api.put('/users/me', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      if (data.data?.user) {
        dispatch(setUser(data.data.user));
        toast.success('Account profile updated successfully.');
        setIsEditing(false);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update profile.');
    } finally {
      setSaving(false);
    }
  };

  const openEditModal = () => {
    setName(user?.name || '');
    setBio(user?.bio || '');
    setAddress(user?.address || '');
    setAvatarFile(null);
    setAvatarPreview(null);
    setIsEditing(true);
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-trust-600" />
            <span className="text-[10px] font-mono uppercase tracking-widest text-slate-400 font-bold">
              Account Identity
            </span>
          </div>
          <h1 className="text-2xl font-extrabold text-slate-900 tracking-tight mt-0.5">
            Member Dossier
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Manage your verified identity, credentials, and reputation score across the EscrowX ledger.
          </p>
        </div>

        <button
          type="button"
          onClick={openEditModal}
          className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs self-start sm:self-auto"
        >
          <Edit3 className="w-3.5 h-3.5" /> Edit Profile
        </button>
      </div>

      {/* Main Profile Card */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-ledger-sm space-y-6">

        {/* User Identity Banner */}
        <div className="flex flex-col sm:flex-row sm:items-center gap-5 pb-6 border-b border-slate-100">
          <div className="relative w-20 h-20 rounded-2xl bg-slate-900 text-white font-extrabold text-2xl flex items-center justify-center overflow-hidden border border-slate-800 shadow-xs flex-shrink-0">
            {user?.avatar ? (
              <img src={user.avatar} alt={user.name} className="w-full h-full object-cover" />
            ) : (
              <span>{user?.name?.[0]?.toUpperCase() || 'U'}</span>
            )}
          </div>

          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900 truncate">{user?.name}</h2>
              {user?.isVerified && (
                <span className="inline-flex items-center gap-1 text-[11px] font-mono font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                  <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Verified Entity
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500 mt-1.5 font-mono">
              <span className="flex items-center gap-1">
                <Mail className="w-3.5 h-3.5 text-slate-400" /> {user?.email}
              </span>
              <span>·</span>
              <span className="capitalize px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-semibold text-[10px]">
                {user?.role} Capability
              </span>
            </div>

            {user?.bio && (
              <p className="text-xs text-slate-600 mt-3 max-w-xl leading-relaxed">
                {user.bio}
              </p>
            )}
          </div>
        </div>

        {/* Audit Metrics Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
              Reputation Score
            </span>
            <div className="flex items-center gap-1.5 mt-1">
              <Star className="w-4 h-4 fill-amber-400 text-amber-400" />
              <span className="text-lg font-extrabold text-slate-900 font-mono">
                {user?.rating?.average ? Number(user.rating.average).toFixed(1) : '0.0'}
              </span>
            </div>
            <span className="text-[11px] text-slate-400 mt-0.5 block font-mono">
              {user?.rating?.count || 0} verified reviews
            </span>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
              Total Purchases
            </span>
            <div className="flex items-center gap-1.5 mt-1">
              <ShoppingBag className="w-4 h-4 text-trust-600" />
              <span className="text-lg font-extrabold text-slate-900 font-mono">
                {user?.totalPurchases || 0}
              </span>
            </div>
            <span className="text-[11px] text-slate-400 mt-0.5 block font-mono">
              Orders placed
            </span>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
              Completed Sales
            </span>
            <div className="flex items-center gap-1.5 mt-1">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span className="text-lg font-extrabold text-slate-900 font-mono">
                {user?.totalSales || 0}
              </span>
            </div>
            <span className="text-[11px] text-slate-400 mt-0.5 block font-mono">
              Settled escrow items
            </span>
          </div>

          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl">
            <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-bold block">
              Ledger Registration
            </span>
            <div className="flex items-center gap-1.5 mt-1">
              <Calendar className="w-4 h-4 text-slate-500" />
              <span className="text-xs font-bold text-slate-800 font-mono">
                {user?.createdAt
                  ? new Date(user.createdAt).toLocaleDateString('en-IN', {
                      month: 'short',
                      year: 'numeric',
                    })
                  : 'Active'}
              </span>
            </div>
            <span className="text-[11px] text-slate-400 mt-0.5 block font-mono">
              Genesis account
            </span>
          </div>
        </div>

        {/* Address & Logistics Information */}
        {user?.address && (
          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl flex items-center gap-3 text-xs text-slate-700">
            <MapPin className="w-4 h-4 text-slate-400 flex-shrink-0" />
            <span>Shipping / Registered Address: <strong>{user.address}</strong></span>
          </div>
        )}
      </div>

      {/* Security & Cryptographic Verification Card */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 shadow-ledger-sm space-y-4">
        <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400 font-mono">
          Security & Access Controls
        </h3>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">Account Credentials</span>
              <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                Active
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Password authentication and JWT refresh tokens safeguard your ledger sessions.
            </p>
            <Link
              to="/forgot-password"
              className="inline-flex items-center gap-1 text-xs text-trust-600 hover:text-trust-800 font-semibold pt-1"
            >
              Reset Master Password <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-900">Email Verification</span>
              <span className="text-[10px] font-mono text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded">
                ✓ Verified
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Two-factor OTP confirmations are routed to your verified inbox: {user?.email}
            </p>
          </div>
        </div>
      </div>

      {/* ── MODAL: EDIT PROFILE ── */}
      <Modal
        isOpen={isEditing}
        onClose={() => !saving && setIsEditing(false)}
        title="Edit Account Dossier"
        subtitle="Update your visible marketplace identity and address"
      >
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Full Legal / Trade Name
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-trust-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Bio / Merchant Overview
            </label>
            <textarea
              rows={3}
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              placeholder="Tell buyers and sellers about your experience, trade interests, or business..."
              className="w-full border border-slate-200 rounded-xl p-3 text-xs focus:outline-none focus:ring-2 focus:ring-trust-600 resize-none"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Shipping / Registered Address
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="City, State, Country"
              className="w-full border border-slate-200 rounded-xl px-3.5 py-2.5 text-xs focus:outline-none focus:ring-2 focus:ring-trust-600"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 uppercase tracking-wider mb-1">
              Profile Avatar Image
            </label>
            <div className="flex items-center gap-3">
              {(avatarPreview || user?.avatar) && (
                <div className="w-12 h-12 rounded-xl overflow-hidden border border-slate-200 flex-shrink-0">
                  <img
                    src={avatarPreview || user.avatar}
                    alt="Preview"
                    className="w-full h-full object-cover"
                  />
                </div>
              )}
              <label className="flex items-center gap-2 px-3 py-2 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer transition">
                <Upload className="w-3.5 h-3.5 text-slate-400" />
                <span>Upload New Avatar</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleAvatarChange}
                  className="sr-only"
                />
              </label>
            </div>
          </div>

          <div className="flex justify-end gap-2.5 pt-3">
            <button
              type="button"
              onClick={() => setIsEditing(false)}
              disabled={saving}
              className="px-4 py-2 border border-slate-200 text-slate-700 rounded-xl text-xs font-semibold hover:bg-slate-50 transition"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition disabled:opacity-50"
            >
              {saving ? 'Updating Dossier...' : 'Save Changes'}
            </button>
          </div>
        </form>
      </Modal>

    </div>
  );
};

export default ProfilePage;
