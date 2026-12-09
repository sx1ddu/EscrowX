import { Suspense, lazy } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';
import AuthBootstrap from './features/auth/AuthBootstrap.jsx';
import { useRealtimeSocket } from './realtime/socketClient.js';
import Loader from './components/common/Loader.jsx';
import ErrorBoundary from './components/common/ErrorBoundary.jsx';

import MainLayout from './components/layout/MainLayout.jsx';
import DashboardLayout from './components/layout/DashboardLayout.jsx';
import ProtectedRoute from './components/auth/ProtectedRoute.jsx';
import RoleRoute from './components/auth/RoleRoute.jsx';

const LoginPage = lazy(() => import('./pages/auth/LoginPage.jsx'));
const RegisterPage = lazy(() => import('./pages/auth/RegisterPage.jsx'));
const VerifyOTPPage = lazy(() => import('./pages/auth/VerifyOTPPage.jsx'));
const ForgotPasswordPage = lazy(() => import('./pages/auth/ForgotPasswordPage.jsx'));
const ResetPasswordPage = lazy(() => import('./pages/auth/ResetPasswordPage.jsx'));
const OAuthCallback = lazy(() => import('./pages/auth/OAuthCallback.jsx'));

const HomePage = lazy(() => import('./pages/buyer/HomePage.jsx'));
const ProductPage = lazy(() => import('./pages/buyer/ProductPage.jsx'));
const OrdersPage = lazy(() => import('./pages/buyer/OrdersPage.jsx'));
const OrderDetailPage = lazy(() => import('./pages/buyer/OrderDetailPage.jsx'));
const RefundsPage = lazy(() => import('./pages/buyer/RefundsPage.jsx'));
const ProfilePage = lazy(() => import('./pages/buyer/ProfilePage.jsx'));
const ChatPage = lazy(() => import('./pages/buyer/ChatPage.jsx'));

const SellerDashboard = lazy(() => import('./pages/seller/SellerDashboard.jsx'));
const CreateProduct = lazy(() => import('./pages/seller/CreateProduct.jsx'));
const MyListings = lazy(() => import('./pages/seller/MyListings.jsx'));
const SellerOrders = lazy(() => import('./pages/seller/SellerOrders.jsx'));
const WalletPage = lazy(() => import('./pages/seller/WalletPage.jsx'));

const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard.jsx'));
const AdminUsers = lazy(() => import('./pages/admin/AdminUsers.jsx'));
const AdminDisputes = lazy(() => import('./pages/admin/AdminDisputes.jsx'));
const AdminProducts = lazy(() => import('./pages/admin/AdminProducts.jsx'));
const AdminPayouts = lazy(() => import('./pages/admin/AdminPayouts.jsx'));
const AdminRefunds = lazy(() => import('./pages/admin/AdminRefunds.jsx'));
const AdminReconciliation = lazy(() => import('./pages/admin/AdminReconciliation.jsx'));
const AdminAuditLog = lazy(() => import('./pages/admin/AdminAuditLog.jsx'));

function RealtimeBridge() {
  useRealtimeSocket();
  return null;
}

export function AppRoutes() {
  const location = useLocation();
  return (
    <ErrorBoundary resetKey={location.pathname}>
    <Suspense fallback={<Loader fullPage text="Loading workspace..." />}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route path="/verify-otp" element={<VerifyOTPPage />} />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/auth/callback" element={<OAuthCallback />} />

        <Route element={<MainLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/products/:id" element={<ProductPage />} />
        </Route>

        <Route
          element={
            <ProtectedRoute>
              <MainLayout />
            </ProtectedRoute>
          }
        >
          <Route path="/orders" element={<OrdersPage />} />
          <Route path="/orders/:id" element={<OrderDetailPage />} />
          <Route path="/refunds" element={<RefundsPage />} />
          <Route path="/chat" element={<ChatPage />} />
          <Route path="/chat/:chatId" element={<ChatPage />} />
          <Route path="/profile" element={<ProfilePage />} />
        </Route>

        <Route
          element={
            <RoleRoute roles={['seller', 'admin']}>
              <DashboardLayout />
            </RoleRoute>
          }
        >
          <Route path="/seller" element={<SellerDashboard />} />
          <Route path="/seller/listings" element={<MyListings />} />
          <Route path="/seller/listings/new" element={<CreateProduct />} />
          <Route path="/seller/orders" element={<SellerOrders />} />
          <Route path="/seller/wallet" element={<WalletPage />} />
        </Route>

        <Route
          element={
            <RoleRoute roles={['admin']}>
              <DashboardLayout />
            </RoleRoute>
          }
        >
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/admin/users" element={<AdminUsers />} />
          <Route path="/admin/disputes" element={<AdminDisputes />} />
          <Route path="/admin/products" element={<AdminProducts />} />
          <Route path="/admin/payouts" element={<AdminPayouts />} />
          <Route path="/admin/refunds" element={<AdminRefunds />} />
          <Route path="/admin/reconciliation" element={<AdminReconciliation />} />
          <Route path="/admin/audit-logs" element={<AdminAuditLog />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
    </ErrorBoundary>
  );
}

function App() {
  return (
    <BrowserRouter>
      <AuthBootstrap>
        <RealtimeBridge />
        <Toaster
          position="top-right"
          toastOptions={{
            duration: 3500,
            style: {
              background: '#0F172A',
              color: '#F8FAFC',
              border: '1px solid #334155',
              borderRadius: '12px',
              fontSize: '12px',
              fontFamily: 'Inter, sans-serif',
              boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
            },
          }}
        />
        <AppRoutes />
      </AuthBootstrap>
    </BrowserRouter>
  );
}

export default App;
