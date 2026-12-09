import { useState, useRef, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  Shield,
  Search,
  MessageSquare,
  Bell,
  User,
  LogOut,
  Menu,
  X,
  Package,
  ShoppingCart,
  Wallet,
  Sliders,
  ChevronDown,
  CheckCircle2,
  ExternalLink,
} from 'lucide-react';
import { logoutUser } from '../../store/slices/session.slice.js';
import { markAllRead } from '../../store/slices/ui.slice.js';

const Navbar = () => {
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const location = useLocation();

  const { user, sessionStatus } = useSelector((s) => s.session);
  const isAuthenticated = sessionStatus === 'authenticated' && Boolean(user);
  const notifications = useSelector((s) => s.ui.notifications) || [];
  const unreadCount = notifications.filter((n) => !n.read).length;

  const [searchVal, setSearchVal] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const notifRef = useRef(null);
  const userMenuRef = useRef(null);

  // Close dropdowns on outside click
  useEffect(() => {
    const handleClickOutside = (e) => {
      if (notifRef.current && !notifRef.current.contains(e.target)) {
        setNotifOpen(false);
      }
      if (userMenuRef.current && !userMenuRef.current.contains(e.target)) {
        setUserMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Close mobile menu on route change
  useEffect(() => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
    setUserMenuOpen(false);
  }, [location.pathname]);

  const handleLogout = async () => {
    await dispatch(logoutUser());
    setUserMenuOpen(false);
    navigate('/login');
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchVal.trim()) {
      navigate(`/?search=${encodeURIComponent(searchVal.trim())}`);
    } else {
      navigate('/');
    }
  };

  const toggleNotifications = () => {
    setNotifOpen((prev) => !prev);
    if (!notifOpen && unreadCount > 0) {
      dispatch(markAllRead());
    }
  };

  const isRole = (role) => user?.role === role;

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">

        {/* ── Brand Logo ── */}
        <div className="flex items-center gap-6">
          <Link to="/" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-center text-white shadow-xs group-hover:bg-trust-700 transition-colors">
              <Shield className="w-5 h-5 text-trust-300" />
            </div>
            <div className="flex flex-col">
              <span className="font-extrabold text-base tracking-tight text-slate-900 leading-none flex items-center gap-1">
                ESCROW<span className="text-trust-600">X</span>
              </span>
              <span className="text-[9px] font-mono tracking-widest uppercase text-slate-400 mt-0.5">
                Trust Ledger
              </span>
            </div>
          </Link>

          {/* Desktop Nav Links */}
          <nav className="hidden lg:flex items-center gap-1">
            <Link
              to="/"
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition ${
                location.pathname === '/' ? 'text-trust-700 bg-trust-50' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
              }`}
            >
              Marketplace
            </Link>

            {isAuthenticated && isRole('buyer') && (
              <Link
                to="/orders"
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition ${
                  location.pathname.startsWith('/orders') ? 'text-trust-700 bg-trust-50' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                My Orders
              </Link>
            )}

            {isAuthenticated && isRole('seller') && (
              <Link
                to="/seller"
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition ${
                  location.pathname.startsWith('/seller') ? 'text-trust-700 bg-trust-50' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                Seller Workspace
              </Link>
            )}

            {isAuthenticated && isRole('admin') && (
              <Link
                to="/admin"
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold uppercase tracking-wider transition ${
                  location.pathname.startsWith('/admin') ? 'text-red-700 bg-red-50' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                Admin Console
              </Link>
            )}
          </nav>
        </div>

        {/* ── Search Bar (Desktop) ── */}
        <form onSubmit={handleSearchSubmit} className="hidden md:flex flex-1 max-w-md mx-4">
          <div className="relative w-full">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchVal}
              onChange={(e) => setSearchVal(e.target.value)}
              placeholder="Search verified escrow listings (e.g. MacBook, iPhone)..."
              className="w-full pl-9 pr-8 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs text-slate-800 placeholder:text-slate-400 focus:bg-white focus:outline-none focus:ring-2 focus:ring-trust-600/20 focus:border-trust-600 transition"
            />
            {searchVal && (
              <button
                type="button"
                onClick={() => { setSearchVal(''); navigate('/'); }}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-xs"
              >
                ✕
              </button>
            )}
          </div>
        </form>

        {/* ── Right Actions ── */}
        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <>
              {/* Chat Icon */}
              <Link
                to="/chat"
                className={`p-2 rounded-lg text-slate-600 hover:text-trust-700 hover:bg-slate-100 transition relative ${
                  location.pathname.startsWith('/chat') ? 'bg-trust-50 text-trust-700' : ''
                }`}
                title="Secure Messages"
              >
                <MessageSquare className="w-4 h-4" />
              </Link>

              {/* Notification Bell Dropdown */}
              <div className="relative" ref={notifRef}>
                <button
                  type="button"
                  onClick={toggleNotifications}
                  className={`p-2 rounded-lg text-slate-600 hover:text-trust-700 hover:bg-slate-100 transition relative ${
                    notifOpen ? 'bg-slate-100 text-trust-700' : ''
                  }`}
                  aria-label="Notifications"
                >
                  <Bell className="w-4 h-4" />
                  {unreadCount > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full bg-trust-600 ring-2 ring-white" />
                  )}
                </button>

                {/* Notifications Drawer */}
                {notifOpen && (
                  <div className="absolute right-0 top-11 w-80 sm:w-96 bg-white border border-slate-200 rounded-xl shadow-ledger-lg z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                    <div className="p-3.5 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Escrow Activity
                        </span>
                        {unreadCount > 0 && (
                          <span className="bg-trust-100 text-trust-700 text-[10px] font-semibold px-2 py-0.5 rounded-full">
                            {unreadCount} new
                          </span>
                        )}
                      </div>
                      {notifications.length > 0 && (
                        <button
                          onClick={() => dispatch(markAllRead())}
                          className="text-[11px] text-trust-600 hover:text-trust-800 font-medium"
                        >
                          Mark all read
                        </button>
                      )}
                    </div>

                    <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 custom-scrollbar">
                      {notifications.length === 0 ? (
                        <div className="py-8 text-center px-4">
                          <Bell className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                          <p className="text-xs text-slate-500">No recent ledger events or notifications.</p>
                        </div>
                      ) : (
                        notifications.map((n) => (
                          <div
                            key={n.id}
                            className={`p-3.5 text-xs transition hover:bg-slate-50 ${
                              !n.read ? 'bg-trust-50/40' : ''
                            }`}
                          >
                            <p className="text-slate-800 font-medium leading-snug">{n.message}</p>
                            <span className="text-[10px] text-slate-400 mt-1 block">
                              {n.type?.toUpperCase()} · Just now
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* User Dropdown */}
              <div className="relative" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setUserMenuOpen((prev) => !prev)}
                  className="flex items-center gap-2 p-1.5 rounded-lg border border-slate-200 hover:border-slate-300 hover:bg-slate-50 transition"
                >
                  <div className="w-7 h-7 rounded-md bg-slate-900 text-white font-semibold text-xs flex items-center justify-center">
                    {user?.name?.[0]?.toUpperCase() || 'U'}
                  </div>
                  <div className="hidden sm:flex flex-col text-left leading-none">
                    <span className="text-xs font-semibold text-slate-900 truncate max-w-[100px]">
                      {user?.name?.split(' ')[0] || 'Account'}
                    </span>
                    <span className="text-[10px] text-slate-400 uppercase tracking-wider font-mono">
                      {user?.role}
                    </span>
                  </div>
                  <ChevronDown className="w-3 h-3 text-slate-400 hidden sm:block" />
                </button>

                {userMenuOpen && (
                  <div className="absolute right-0 top-11 w-56 bg-white border border-slate-200 rounded-xl shadow-ledger-lg z-50 py-1 overflow-hidden animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-4 py-3 border-b border-slate-100 bg-slate-50/50">
                      <p className="text-xs font-semibold text-slate-900 truncate">{user?.name}</p>
                      <p className="text-[11px] text-slate-500 font-mono truncate">{user?.email}</p>
                      <div className="mt-1.5 flex items-center gap-1.5">
                        <span className="text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {user?.role}
                        </span>
                        {user?.isVerified && (
                          <span className="text-[10px] text-emerald-700 font-medium flex items-center gap-0.5">
                            <CheckCircle2 className="w-3 h-3" /> Verified
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="py-1 text-xs text-slate-700">
                      <Link
                        to="/profile"
                        onClick={() => setUserMenuOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2 hover:bg-slate-50"
                      >
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        Account Dossier
                      </Link>

                      {isRole('buyer') && (
                        <>
                          <Link
                            to="/orders"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 hover:bg-slate-50"
                          >
                            <ShoppingCart className="w-3.5 h-3.5 text-slate-400" />
                            Purchases & Escrows
                          </Link>
                          <Link
                            to="/refunds"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 hover:bg-slate-50"
                          >
                            <Wallet className="w-3.5 h-3.5 text-slate-400" />
                            My Refunds
                          </Link>
                        </>
                      )}

                      {isRole('seller') && (
                        <>
                          <Link
                            to="/seller"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 hover:bg-slate-50"
                          >
                            <Sliders className="w-3.5 h-3.5 text-slate-400" />
                            Seller Dashboard
                          </Link>
                          <Link
                            to="/seller/wallet"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 hover:bg-slate-50"
                          >
                            <Wallet className="w-3.5 h-3.5 text-slate-400" />
                            Escrow Ledger & Wallet
                          </Link>
                          <Link
                            to="/seller/listings"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2.5 px-4 py-2 hover:bg-slate-50"
                          >
                            <Package className="w-3.5 h-3.5 text-slate-400" />
                            Catalog Management
                          </Link>
                        </>
                      )}

                      {isRole('admin') && (
                        <Link
                          to="/admin"
                          onClick={() => setUserMenuOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2 hover:bg-slate-50 text-red-700"
                        >
                          <Shield className="w-3.5 h-3.5 text-red-500" />
                          System Administration
                        </Link>
                      )}
                    </div>

                    <div className="border-t border-slate-100 pt-1">
                      <button
                        onClick={handleLogout}
                        className="w-full flex items-center gap-2.5 px-4 py-2 text-xs text-red-600 hover:bg-red-50 text-left transition"
                      >
                        <LogOut className="w-3.5 h-3.5 text-red-500" />
                        Sign Out
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                to="/login"
                className="px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition"
              >
                Sign In
              </Link>
              <Link
                to="/register"
                className="px-4 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg hover:bg-trust-700 transition shadow-xs"
              >
                Open Account
              </Link>
            </div>
          )}

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            className="p-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 lg:hidden"
            aria-label="Toggle navigation menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* ── Mobile Navigation Drawer ── */}
      {mobileMenuOpen && (
        <div className="lg:hidden border-t border-slate-200 bg-white px-4 pt-3 pb-6 space-y-4 animate-in slide-in-from-top duration-150">
          {/* Mobile Search */}
          <form onSubmit={handleSearchSubmit}>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchVal}
                onChange={(e) => setSearchVal(e.target.value)}
                placeholder="Search products..."
                className="w-full pl-9 pr-4 py-2 bg-slate-50 border border-slate-200 rounded-lg text-xs"
              />
            </div>
          </form>

          <nav className="flex flex-col gap-1 text-sm font-medium">
            <Link
              to="/"
              className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50 flex items-center justify-between"
            >
              Marketplace
              <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
            </Link>

            {isAuthenticated ? (
              <>
                {isRole('buyer') && (
                  <>
                    <Link to="/orders" className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50">
                      My Orders & Escrow
                    </Link>
                    <Link to="/refunds" className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50">
                      My Refunds
                    </Link>
                  </>
                )}
                {isRole('seller') && (
                  <>
                    <Link to="/seller" className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50">
                      Seller Dashboard
                    </Link>
                    <Link to="/seller/listings" className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50">
                      My Listings
                    </Link>
                    <Link to="/seller/wallet" className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50">
                      Escrow Wallet & Payouts
                    </Link>
                  </>
                )}
                {isRole('admin') && (
                  <Link to="/admin" className="px-3 py-2 rounded-lg text-red-700 hover:bg-red-50">
                    Admin Console
                  </Link>
                )}
                <Link to="/chat" className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50">
                  Messages
                </Link>
                <Link to="/profile" className="px-3 py-2 rounded-lg text-slate-800 hover:bg-slate-50">
                  Profile & Security
                </Link>
                <button
                  onClick={handleLogout}
                  className="w-full text-left px-3 py-2 rounded-lg text-red-600 hover:bg-red-50 font-medium"
                >
                  Sign Out
                </button>
              </>
            ) : (
              <div className="pt-2 flex flex-col gap-2">
                <Link
                  to="/login"
                  className="w-full text-center py-2 text-xs font-semibold border border-slate-200 rounded-lg"
                >
                  Sign In
                </Link>
                <Link
                  to="/register"
                  className="w-full text-center py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg"
                >
                  Create Free Account
                </Link>
              </div>
            )}
          </nav>
        </div>
      )}
    </header>
  );
};

export default Navbar;
