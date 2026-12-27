import { Routes, Route, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { lazy, Suspense, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuthStore } from '@/store/auth-store';
import { useCartStore } from '@/store/cart-store';
import { navigateToLoginEvent } from '@/lib/api';
import { RootLayout } from './layouts/root-layout';
import { Toaster } from '@/components/ui/toast';
import { TooltipProvider } from '@/components/ui/tooltip';
import { HomePage } from './pages/home-page';

// Each page is its own chunk; only the home page ships in the entry bundle.
const LoginPage = lazy(() => import('./pages/auth/login-page').then((m) => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('./pages/auth/register-page').then((m) => ({ default: m.RegisterPage })));
const ForgotPasswordPage = lazy(() => import('./pages/forgot-password-page').then((m) => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('./pages/reset-password-page').then((m) => ({ default: m.ResetPasswordPage })));
const VerifyEmailPage = lazy(() => import('./pages/verify-email-page').then((m) => ({ default: m.VerifyEmailPage })));
const ProductsPage = lazy(() => import('./pages/product-listing-page').then((m) => ({ default: m.ProductsPage })));
const ProductDetailPage = lazy(() => import('./pages/product-detail-page').then((m) => ({ default: m.ProductDetailPage })));
const ProductReviewsPage = lazy(() => import('./pages/product-reviews-page').then((m) => ({ default: m.ProductReviewsPage })));
const SearchPage = lazy(() => import('./pages/search-page').then((m) => ({ default: m.SearchPage })));
const CategoriesPage = lazy(() => import('./pages/categories-page').then((m) => ({ default: m.CategoriesPage })));
const CartPage = lazy(() => import('./pages/user/cart-page').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/checkout-page').then((m) => ({ default: m.CheckoutPage })));
const ProfilePage = lazy(() => import('./pages/user/profile-page').then((m) => ({ default: m.ProfilePage })));
const OrdersPage = lazy(() => import('./pages/user/orders-page').then((m) => ({ default: m.OrdersPage })));
const OrderDetailPage = lazy(() => import('./pages/user/order-detail-page').then((m) => ({ default: m.OrderDetailPage })));
const AddressesPage = lazy(() => import('./pages/user/addresses-page').then((m) => ({ default: m.AddressesPage })));
const WishlistsPage = lazy(() => import('./pages/user/wishlists-page').then((m) => ({ default: m.WishlistsPage })));
const NotificationsPage = lazy(() => import('./pages/notifications-page').then((m) => ({ default: m.NotificationsPage })));
const NotificationPreferencesPage = lazy(() => import('./pages/notification-preferences-page').then((m) => ({ default: m.NotificationPreferencesPage })));
const SavedCartsPage = lazy(() => import('./pages/saved-carts-page').then((m) => ({ default: m.SavedCartsPage })));
const BecomeSellerPage = lazy(() => import('./pages/become-seller-page').then((m) => ({ default: m.BecomeSellerPage })));
const StaticPage = lazy(() => import('./pages/static/static-page').then((m) => ({ default: m.StaticPage })));
const SellerDashboardPage = lazy(() => import('./pages/seller/seller-dashboard-page').then((m) => ({ default: m.SellerDashboardPage })));
const SellerProductsPage = lazy(() => import('./pages/seller/seller-products-page').then((m) => ({ default: m.SellerProductsPage })));
const AdminDashboardPage = lazy(() => import('./pages/admin/admin-dashboard-page').then((m) => ({ default: m.AdminDashboardPage })));
const AdminUsersPage = lazy(() => import('./pages/admin/admin-users-page').then((m) => ({ default: m.AdminUsersPage })));
const AdminProductsPage = lazy(() => import('./pages/admin/admin-products-page').then((m) => ({ default: m.AdminProductsPage })));
const AdminOrdersPage = lazy(() => import('./pages/admin/admin-orders-page').then((m) => ({ default: m.AdminOrdersPage })));
const AdminSettingsPage = lazy(() => import('./pages/admin/admin-settings-page').then((m) => ({ default: m.AdminSettingsPage })));
const DashboardPage = lazy(() => import('./pages/user/dashboard-page').then((m) => ({ default: m.DashboardPage })));
const MyReviewsPage = lazy(() => import('./pages/user/my-reviews-page').then((m) => ({ default: m.MyReviewsPage })));
const NotFoundPage = lazy(() => import('./pages/not-found-page').then((m) => ({ default: m.NotFoundPage })));

const pageVariants = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.35, ease: [0.25, 0.1, 0.25, 1] as const } },
  exit: { opacity: 0, y: -8, transition: { duration: 0.2 } },
};

function PageWrap({ children }: { children: React.ReactNode }) {
  return (
    <motion.div variants={pageVariants} initial="initial" animate="animate" exit="exit">
      {children}
    </motion.div>
  );
}

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return <>{children}</>;
}

function AdminRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuthStore();
  if (!isAuthenticated || user?.role !== 'admin') return <Navigate to="/" replace />;
  return <>{children}</>;
}

function SellerRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, user } = useAuthStore();
  if (!isAuthenticated || user?.sellerStatus !== 'APPROVED') return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  const checkAuth = useAuthStore((s) => s.checkAuth);
  const userId = useAuthStore((s) => (s.isAuthenticated ? s.user?.id : undefined));
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);

  // The cart belongs to the signed-in user: load it on login, drop it on logout.
  useEffect(() => {
    if (userId) useCartStore.getState().fetchCart();
    else useCartStore.getState().reset();
  }, [userId]);

  // Listen for soft "go to login" requests from the api interceptor (e.g.,
  // when a refresh token is genuinely invalid). We use react-router
  // navigation instead of window.location.assign so we don't trigger a hard
  // page reload — which would re-run checkAuth, get the same 401, and loop.
  useEffect(() => {
    const handler = () => navigate('/login');
    window.addEventListener(navigateToLoginEvent, handler);
    return () => window.removeEventListener(navigateToLoginEvent, handler);
  }, [navigate]);

  return (
    <TooltipProvider delayDuration={150}>
      <Toaster>
        <RootLayout>
          <AnimatePresence mode="wait">
            <PageWrap key={location.pathname}>
              <Suspense fallback={<div className="min-h-[60vh]" aria-busy="true" />}>
              <Routes location={location}>
              <Route path="/" element={<HomePage />} />
              <Route path="/dashboard" element={<ProtectedRoute><DashboardPage /></ProtectedRoute>} />
              <Route path="/my-reviews" element={<ProtectedRoute><MyReviewsPage /></ProtectedRoute>} />
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/forgot-password" element={<ForgotPasswordPage />} />
              <Route path="/reset-password" element={<ResetPasswordPage />} />
              <Route path="/verify-email" element={<VerifyEmailPage />} />
              <Route path="/products" element={<ProductsPage />} />
              <Route path="/products/:id" element={<ProductDetailPage />} />
              <Route path="/products/:productId/reviews" element={<ProductReviewsPage />} />
              <Route path="/categories" element={<CategoriesPage />} />
              <Route path="/search" element={<SearchPage />} />
              <Route path="/cart" element={<ProtectedRoute><CartPage /></ProtectedRoute>} />
              <Route path="/checkout" element={<ProtectedRoute><CheckoutPage /></ProtectedRoute>} />
              <Route path="/profile" element={<ProtectedRoute><ProfilePage /></ProtectedRoute>} />
              <Route path="/orders" element={<ProtectedRoute><OrdersPage /></ProtectedRoute>} />
              <Route path="/orders/:id" element={<ProtectedRoute><OrderDetailPage /></ProtectedRoute>} />
              <Route path="/addresses" element={<ProtectedRoute><AddressesPage /></ProtectedRoute>} />
              <Route path="/wishlists" element={<ProtectedRoute><WishlistsPage /></ProtectedRoute>} />
              <Route path="/notifications" element={<ProtectedRoute><NotificationsPage /></ProtectedRoute>} />
              <Route path="/notifications/preferences" element={<ProtectedRoute><NotificationPreferencesPage /></ProtectedRoute>} />
              <Route path="/saved-carts" element={<ProtectedRoute><SavedCartsPage /></ProtectedRoute>} />
              <Route path="/become-seller" element={<ProtectedRoute><BecomeSellerPage /></ProtectedRoute>} />
              <Route path="/seller" element={<SellerRoute><SellerDashboardPage /></SellerRoute>} />
              <Route path="/seller/products" element={<SellerRoute><SellerProductsPage /></SellerRoute>} />
              <Route path="/admin" element={<AdminRoute><AdminDashboardPage /></AdminRoute>} />
              <Route path="/admin/users" element={<AdminRoute><AdminUsersPage /></AdminRoute>} />
              <Route path="/admin/products" element={<AdminRoute><AdminProductsPage /></AdminRoute>} />
              <Route path="/admin/orders" element={<AdminRoute><AdminOrdersPage /></AdminRoute>} />
              <Route path="/admin/settings" element={<AdminRoute><AdminSettingsPage /></AdminRoute>} />
              <Route path="/about" element={<StaticPage slug="about" />} />
              <Route path="/careers" element={<StaticPage slug="careers" />} />
              <Route path="/contact" element={<StaticPage slug="contact" />} />
              <Route path="/help" element={<StaticPage slug="help" />} />
              <Route path="/shipping" element={<StaticPage slug="shipping" />} />
              <Route path="/returns" element={<StaticPage slug="returns" />} />
              <Route path="/privacy" element={<StaticPage slug="privacy" />} />
              <Route path="/terms" element={<StaticPage slug="terms" />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
            </Suspense>
          </PageWrap>
        </AnimatePresence>
      </RootLayout>
    </Toaster>
    </TooltipProvider>
  );
}
