import { useEffect, useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams, Link } from 'react-router-dom';
import {
  Shield,
  ShieldCheck,
  Lock,
  Truck,
  CheckCircle2,
  ArrowRight,
  SlidersHorizontal,
  Package,
  Sparkles,
  DollarSign,
} from 'lucide-react';
import api from '../../api/client.js';
import { ENDPOINTS } from '../../api/endpoints.js';
import { queryKeys } from '../../api/queryKeys.js';
import { parseRupeesToPaise } from '../../utils/money.js';
import ProductCard from '../../components/common/ProductCard.jsx';
import Loader from '../../components/common/Loader.jsx';
import EmptyState from '../../components/common/EmptyState.jsx';
import { CATEGORIES, CONDITIONS } from '../../constants/index.js';

const protocolSteps = [
  {
    step: '01',
    phase: 'Capital Lock',
    title: 'Buyer Deposits Funds',
    desc: 'Payment captured via Razorpay and posted atomically to an isolated double-entry escrow ledger.',
    icon: Lock,
    accent: 'text-amber-600 bg-amber-50 border-amber-200',
    tag: '100% Protected',
  },
  {
    step: '02',
    phase: 'Tracked Dispatch',
    title: 'Seller Fulfils Order',
    desc: 'Seller packages the product and dispatches with verified courier tracking. Escrow state advances to in-transit.',
    icon: Truck,
    accent: 'text-blue-600 bg-blue-50 border-blue-200',
    tag: 'Verified Carrier',
  },
  {
    step: '03',
    phase: 'Inspection Window',
    title: 'Buyer Inspects Item',
    desc: 'Buyer examines delivery condition. 7-day automated release timer protects seller while buyer verifies item authenticity.',
    icon: CheckCircle2,
    accent: 'text-purple-600 bg-purple-50 border-purple-200',
    tag: '7-Day Window',
  },
  {
    step: '04',
    phase: 'Ledger Settlement',
    title: 'Automated Disbursement',
    desc: 'Buyer confirms delivery or auto-release triggers. Funds credit to seller wallet minus transparent 2% platform fee.',
    icon: DollarSign,
    accent: 'text-emerald-600 bg-emerald-50 border-emerald-200',
    tag: 'Instant Payout',
  },
];

const HomePage = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const catalogRef = useRef(null);

  const [page, setPage] = useState(1);
  const [activeStep, setActiveStep] = useState(0);

  const categoryParam = searchParams.get('category') || '';
  const searchQuery = searchParams.get('search') || '';

  const [filters, setFilters] = useState({
    category: categoryParam,
    condition: '',
    minPrice: '',
    maxPrice: '',
    sort: 'newest',
  });

  // Keep internal filter state in sync with URL search params
  useEffect(() => {
    if (categoryParam !== filters.category) {
      setFilters((prev) => ({ ...prev, category: categoryParam }));
    }
  }, [categoryParam, filters.category]);

  const queryParams = {
    page,
    limit: 12,
    sort: filters.sort,
    ...(searchQuery ? { search: searchQuery } : {}),
    ...(filters.category ? { category: filters.category } : {}),
    ...(filters.condition ? { condition: filters.condition } : {}),
    ...(filters.minPrice && parseRupeesToPaise(filters.minPrice) !== null
      ? { minPriceInPaise: parseRupeesToPaise(filters.minPrice) }
      : {}),
    ...(filters.maxPrice && parseRupeesToPaise(filters.maxPrice) !== null
      ? { maxPriceInPaise: parseRupeesToPaise(filters.maxPrice) }
      : {}),
  };

  const { data, isLoading: loading } = useQuery({
    queryKey: queryKeys.products.list(queryParams),
    queryFn: async () => {
      const { data: res } = await api.get(ENDPOINTS.PRODUCTS.LIST, { params: queryParams });
      return res?.data || res;
    },
  });

  const products = data?.products || [];
  const total = data?.total ?? 0;
  const totalPages = data?.totalPages ?? 1;

  const handleCategoryClick = (cat) => {
    const nextCat = filters.category === cat ? '' : cat;
    setFilters((prev) => ({ ...prev, category: nextCat }));
    setPage(1);

    const nextParams = new URLSearchParams(searchParams);
    if (nextCat) {
      nextParams.set('category', nextCat);
    } else {
      nextParams.delete('category');
    }
    setSearchParams(nextParams);
  };

  const handleClearFilters = () => {
    setFilters({
      category: '',
      condition: '',
      minPrice: '',
      maxPrice: '',
      sort: 'newest',
    });
    setSearchParams({});
    setPage(1);
  };

  const scrollToCatalog = () => {
    catalogRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  return (
    <div className="space-y-16">

      {/* ── 1. SIGNATURE HERO: THE TRUST LEDGER ── */}
      <section className="relative overflow-hidden bg-white border border-slate-200 rounded-3xl p-6 sm:p-10 lg:p-14 shadow-ledger-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-8 items-center">

          {/* Left Column: Editorial Value Proposition */}
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-900 text-white text-xs font-semibold tracking-wide uppercase font-mono shadow-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
              Institutional Escrow Architecture
            </div>

            <h1 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold text-slate-900 tracking-tight leading-[1.12]">
              Trade Without <span className="text-trust-600 underline decoration-slate-300 underline-offset-8">Counterparty</span> Risk.
            </h1>

            <p className="text-slate-600 text-sm sm:text-base leading-relaxed max-w-xl font-normal">
              EscrowX isolates purchase capital in protected custody until physical delivery is inspected and confirmed.
              Zero payment fraud for buyers, zero false disputes for sellers, and 100% settlement transparency.
            </p>

            {/* Micro Trust Stats */}
            <div className="grid grid-cols-3 gap-4 pt-2 border-y border-slate-100 py-4 max-w-lg">
              <div>
                <span className="text-xs text-slate-400 uppercase tracking-wider block font-mono font-medium">Fee</span>
                <span className="text-xl font-extrabold text-slate-900 font-mono">2.0%</span>
                <span className="text-[11px] text-slate-500 block">Flat protocol rate</span>
              </div>
              <div>
                <span className="text-xs text-slate-400 uppercase tracking-wider block font-mono font-medium">Custody</span>
                <span className="text-xl font-extrabold text-slate-900 font-mono">100%</span>
                <span className="text-[11px] text-slate-500 block">Automated hold</span>
              </div>
              <div>
                <span className="text-xs text-slate-400 uppercase tracking-wider block font-mono font-medium">Settlement</span>
                <span className="text-xl font-extrabold text-slate-900 font-mono">7 Days</span>
                <span className="text-[11px] text-slate-500 block">Auto-release timer</span>
              </div>
            </div>

            {/* CTAs */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
              <button
                type="button"
                onClick={scrollToCatalog}
                className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-slate-900 text-white rounded-xl text-xs font-semibold hover:bg-trust-700 transition shadow-xs"
              >
                Browse Verified Catalog <ArrowRight className="w-4 h-4" />
              </button>
              <Link
                to="/register"
                className="inline-flex items-center justify-center gap-2 px-6 py-3 bg-slate-50 text-slate-800 border border-slate-200 rounded-xl text-xs font-semibold hover:bg-slate-100 hover:border-slate-300 transition"
              >
                Open Merchant Account
              </Link>
            </div>
          </div>

          {/* Right Column: Interactive Escrow Lifecycle Visualizer */}
          <div className="lg:col-span-5 bg-slate-50 border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs">
            <div className="flex items-center justify-between pb-4 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <Shield className="w-4 h-4 text-trust-600" />
                <span className="text-xs font-bold uppercase tracking-wider text-slate-900 font-mono">
                  Live Escrow State Machine
                </span>
              </div>
              <span className="text-[10px] bg-emerald-100 text-emerald-800 font-mono font-semibold px-2 py-0.5 rounded">
                Active Protocol
              </span>
            </div>

            {/* Protocol Stages Interactive Stepper */}
            <div className="mt-4 space-y-2.5">
              {protocolSteps.map((s, idx) => {
                const Icon = s.icon;
                const isCurrent = activeStep === idx;
                return (
                  <div
                    key={s.step}
                    onClick={() => setActiveStep(idx)}
                    className={`p-3.5 rounded-xl border transition-all cursor-pointer ${
                      isCurrent
                        ? 'bg-white border-trust-600 shadow-ledger-sm ring-1 ring-trust-600/20'
                        : 'bg-white/60 border-slate-200 hover:bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-2.5">
                        <span className={`w-6 h-6 rounded-md flex items-center justify-center text-[11px] font-mono font-bold ${
                          isCurrent ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-500'
                        }`}>
                          <Icon className="w-3.5 h-3.5" />
                        </span>
                        <div>
                          <p className="text-xs font-bold text-slate-900 leading-tight">{s.title}</p>
                          <span className="text-[10px] font-mono text-slate-400 uppercase">{s.phase}</span>
                        </div>
                      </div>
                      <span className="text-[10px] font-mono font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                        {s.tag}
                      </span>
                    </div>
                    {isCurrent && (
                      <p className="text-xs text-slate-600 mt-2.5 pl-8 leading-relaxed border-l-2 border-trust-600">
                        {s.desc}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>

            {/* Visual Settlement Guarantee Bar */}
            <div className="mt-5 pt-4 border-t border-slate-200 flex items-center justify-between text-xs text-slate-500">
              <span className="flex items-center gap-1.5 text-[11px]">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Razorpay HMAC Validated
              </span>
              <span className="font-mono text-[10px] text-slate-400">
                Double-Entry Ledger
              </span>
            </div>
          </div>

        </div>
      </section>

      {/* ── 2. BUYER & SELLER VALUE PROPOSITION ARCHITECTURE ── */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Buyer Protection Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-ledger-sm">
          <div className="w-10 h-10 rounded-xl bg-trust-50 border border-trust-100 flex items-center justify-center text-trust-700">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-trust-700 font-bold">
              Buyer Assurance Protocol
            </span>
            <h3 className="text-lg font-bold text-slate-900 tracking-tight mt-0.5">
              Inspect Before Funds Settle
            </h3>
          </div>
          <ul className="space-y-2.5 text-xs text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <span><strong>Guaranteed Escrow Custody:</strong> Funds remain securely locked in EscrowX until you click "Confirm Delivery".</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <span><strong>Full Refund Rights:</strong> If the product never arrives or differs substantially from its description, raise a dispute for refund.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <span><strong>Verified Sellers:</strong> Every seller maintains an audit history of completed transactions and verified buyer ratings.</span>
            </li>
          </ul>
        </div>

        {/* Seller Assurance Card */}
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4 shadow-ledger-sm">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-emerald-700">
            <Lock className="w-5 h-5" />
          </div>
          <div>
            <span className="text-[10px] font-mono uppercase tracking-wider text-emerald-700 font-bold">
              Seller Protection Protocol
            </span>
            <h3 className="text-lg font-bold text-slate-900 tracking-tight mt-0.5">
              Verified Capital Before You Dispatch
            </h3>
          </div>
          <ul className="space-y-2.5 text-xs text-slate-600">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <span><strong>Zero Payment Fraud:</strong> You never ship an item until EscrowX confirms 100% payment capture in escrow.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <span><strong>7-Day Automated Release:</strong> If a buyer neglects to confirm delivery after receiving goods, funds auto-release to your wallet.</span>
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 flex-shrink-0 mt-0.5" />
              <span><strong>Direct Bank Payouts:</strong> Withdraw wallet earnings directly to your verified IFSC bank account at any time.</span>
            </li>
          </ul>
        </div>
      </section>

      {/* ── 3. LIVE VERIFIED MARKETPLACE & CATALOG ── */}
      <section ref={catalogRef} className="space-y-6">

        {/* Section Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-2 h-2 rounded-full bg-trust-600" />
              <span className="text-[11px] font-mono uppercase tracking-widest text-slate-400 font-bold">
                Catalog Registry
              </span>
            </div>
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 mt-1">
              Active Escrow Listings
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Every listing verified with buyer protection and automated settlement guarantees.
            </p>
          </div>

          <div className="text-xs font-mono text-slate-500">
            Total Available: <strong className="text-slate-900">{total}</strong> products
          </div>
        </div>

        {/* Category Pills Bar */}
        <div className="flex items-center gap-2 overflow-x-auto pb-2 custom-scrollbar">
          <button
            type="button"
            onClick={() => handleCategoryClick('')}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition border ${
              !filters.category
                ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            All Items
          </button>
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => handleCategoryClick(cat)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-medium whitespace-nowrap transition border ${
                filters.category === cat
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        {/* Comprehensive Filters Toolbar */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 shadow-2xs">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 mr-1">
              <SlidersHorizontal className="w-3.5 h-3.5 text-slate-400" />
              <span>Filters</span>
            </div>

            {/* Condition Dropdown */}
            <select
              value={filters.condition}
              onChange={(e) => {
                setFilters((f) => ({ ...f, condition: e.target.value }));
                setPage(1);
              }}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600"
            >
              <option value="">All Conditions</option>
              {CONDITIONS.map((c) => (
                <option key={c} value={c} className="capitalize">
                  {c}
                </option>
              ))}
            </select>

            {/* Min Price */}
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-mono">₹</span>
              <input
                type="number"
                placeholder="Min Price"
                value={filters.minPrice}
                onChange={(e) => {
                  setFilters((f) => ({ ...f, minPrice: e.target.value }));
                  setPage(1);
                }}
                className="pl-6 pr-2 py-1.5 border border-slate-200 rounded-lg text-xs w-24 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600 font-mono"
              />
            </div>

            {/* Max Price */}
            <div className="relative">
              <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 font-mono">₹</span>
              <input
                type="number"
                placeholder="Max Price"
                value={filters.maxPrice}
                onChange={(e) => {
                  setFilters((f) => ({ ...f, maxPrice: e.target.value }));
                  setPage(1);
                }}
                className="pl-6 pr-2 py-1.5 border border-slate-200 rounded-lg text-xs w-24 bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600 font-mono"
              />
            </div>

            {/* Sorting */}
            <select
              value={filters.sort}
              onChange={(e) => {
                setFilters((f) => ({ ...f, sort: e.target.value }));
                setPage(1);
              }}
              className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs bg-slate-50 focus:bg-white focus:outline-none focus:ring-1 focus:ring-trust-600"
            >
              <option value="newest">Newest Additions</option>
              <option value="price_asc">Price: Low to High</option>
              <option value="price_desc">Price: High to Low</option>
            </select>

            {(filters.category || filters.condition || filters.minPrice || filters.maxPrice || searchQuery) && (
              <button
                type="button"
                onClick={handleClearFilters}
                className="ml-auto text-xs text-red-600 hover:text-red-700 font-medium flex items-center gap-1"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>

        {/* Product Cards Grid */}
        {loading ? (
          <Loader text="Querying verified ledger products..." fullPage={false} />
        ) : products.length === 0 ? (
          <EmptyState
            icon={Package}
            title="No verified products found"
            description="No active listings match your selected search query and filter criteria. Try resetting your parameters."
            action={
              <button
                type="button"
                onClick={handleClearFilters}
                className="px-4 py-2 bg-slate-900 text-white rounded-lg text-xs font-semibold hover:bg-trust-700 transition"
              >
                Reset All Filters
              </button>
            }
          />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-5">
              {products.map((product) => (
                <ProductCard key={product._id} product={product} />
              ))}
            </div>

            {/* Pagination Controls */}
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-6">
                <button
                  type="button"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
                >
                  Previous
                </button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setPage(p)}
                      className={`w-8 h-8 rounded-lg text-xs font-mono font-medium transition ${
                        page === p
                          ? 'bg-slate-900 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:border-slate-300'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  disabled={page >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  className="px-3 py-1.5 border border-slate-200 rounded-lg text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition"
                >
                  Next
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {/* ── 4. AI-ASSISTED DISPUTE RESOLUTION TRANSPARENCY ── */}
      <section className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-10 shadow-ledger-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <div className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-trust-700 font-bold px-2.5 py-1 rounded-md bg-trust-50">
              <Sparkles className="w-3.5 h-3.5 text-trust-600" />
              Machine-Verified Dispute Arbitration
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900 tracking-tight">
              Gemini AI Claim Analysis & Neutral Resolution
            </h2>
            <p className="text-slate-600 text-xs sm:text-sm leading-relaxed">
              When a dispute is initiated by either party, the EscrowX arbitration engine assesses the claim using Google Gemini AI. The system generates an impartial risk score (0-100) based on historical delivery timelines, buyer-seller messaging logs, and claim descriptions before submitting to admin adjudicators for settlement.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                <p className="text-xs font-bold text-slate-900">Frozen Capital Protection</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Escrow timer stops immediately upon dispute filing.</p>
              </div>
              <div className="p-3 bg-slate-50 rounded-xl border border-slate-200/80">
                <p className="text-xs font-bold text-slate-900">Deterministic Refunds</p>
                <p className="text-[11px] text-slate-500 mt-0.5">Admin resolution triggers automated wallet credit or seller release.</p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 bg-slate-900 text-white rounded-2xl p-6 font-mono text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <span className="text-[10px] text-slate-400 uppercase tracking-widest">
                Arbitration Ledger Metric
              </span>
              <span className="text-emerald-400 text-[10px]">VERIFIED AI ENGINE</span>
            </div>

            <div className="space-y-2">
              <div className="flex justify-between text-slate-300">
                <span>Evaluation Latency:</span>
                <span className="text-white">&lt; 1.2s</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Risk Score Range:</span>
                <span className="text-white">0 (Safe) - 100 (High Risk)</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Adjudication Authority:</span>
                <span className="text-white">Human Arbiter + AI Aid</span>
              </div>
            </div>

            <div className="p-3 bg-slate-800/80 rounded-lg text-[11px] text-slate-300 border border-slate-700/60">
              "System objective: Protect legitimate capital and eliminate fraudulent buyer remorse and seller non-delivery."
            </div>
          </div>
        </div>
      </section>

      {/* ── 5. FINAL ESCROW CONVERSION CALLOUT ── */}
      <section className="bg-slate-900 text-white rounded-3xl p-8 sm:p-12 text-center space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-trust-600/30 border border-trust-500/40 flex items-center justify-center text-trust-300 mx-auto">
          <Shield className="w-6 h-6" />
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
          Ready for High-Trust P2P Commerce?
        </h2>
        <p className="text-slate-400 text-xs sm:text-sm max-w-lg mx-auto leading-relaxed">
          Whether you are buying electronics, luxury items, or vehicles, or selling high-value goods, EscrowX delivers bank-grade transaction certainty.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
          <Link
            to="/register"
            className="w-full sm:w-auto px-6 py-3 bg-white text-slate-950 font-semibold text-xs rounded-xl hover:bg-slate-100 transition shadow-xs"
          >
            Create Your Escrow Account
          </Link>
          <button
            type="button"
            onClick={scrollToCatalog}
            className="w-full sm:w-auto px-6 py-3 bg-slate-800 text-slate-200 border border-slate-700 font-semibold text-xs rounded-xl hover:bg-slate-700 transition"
          >
            Explore Active Listings
          </button>
        </div>
      </section>

    </div>
  );
};

export default HomePage;
