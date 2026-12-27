import axios, { AxiosError, AxiosInstance, AxiosResponse, InternalAxiosRequestConfig } from 'axios';

const API_BASE_URL = import.meta.env.VITE_API_URL || '/api/v1';

/**
 * Type definitions for the canonical service envelope.
 *     Success: { success: true,  data: T }
 *     Error:   { success: false, error: { code, message, details? } }
 */
export interface ApiSuccess<T> {
  success: true;
  data: T;
}
export interface ApiError {
  success: false;
  error: {
    code: string;
    message: string;
    details?: Record<string, unknown> | null;
  };
}
export type ApiEnvelope<T> = ApiSuccess<T> | ApiError;

export interface Tokens {
  accessToken: string;
  refreshToken?: string;
}

let refreshPromise: Promise<Tokens | null> | null = null;

/**
 * Soft navigation hook. The auth interceptor lives outside React's component
 * tree, so it can't call useNavigate. Instead, it dispatches this custom event
 * and the App-level effect performs a react-router Navigate to /login. This
 * avoids a hard page reload — which would re-trigger the same 401 / refresh
 * loop and look like the page is "auto-reloading every second".
 */
export const navigateToLoginEvent = 'app:navigate-to-login';
export const navigateToLogin = (): void => {
  // localStorage cleared in caller before this fires
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(navigateToLoginEvent));
  }
};

/**
 * Single refresh attempt shared across concurrent 401s — prevents the
 * stampede seen in the previous interceptor (every failed request triggered
 * its own /auth/refresh call).
 */
const performRefresh = async (): Promise<Tokens | null> => {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const refreshToken = localStorage.getItem('refreshToken');
      if (!refreshToken) return null;
      const res = await axios.post<ApiEnvelope<Tokens>>(
        `${API_BASE_URL}/auth/refresh`,
        { refreshToken }
      );
      if (!res.data.success) return null;
      const tokens = res.data.data;
      localStorage.setItem('token', tokens.accessToken);
      if (tokens.refreshToken) {
        localStorage.setItem('refreshToken', tokens.refreshToken);
      }
      return tokens;
    } catch (error) {
      // Only treat 401 (refresh token invalid/expired) as "we must log out".
      // 5xx / network errors are transient — return a sentinel so the caller
      // can re-throw the original 401 instead of bouncing the user.
      if (axios.isAxiosError(error) && error.response?.status === 401) {
        return null;
      }
      throw error;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
};

/** A 401 from these means bad credentials, not an expired access token. */
const NO_REFRESH = [
  '/auth/login', '/auth/register', '/auth/refresh', '/auth/logout',
  '/auth/forgot-password', '/auth/reset-password', '/auth/verify-email', '/auth/change-password',
];

export const api: AxiosInstance = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15_000,
  headers: { 'Content-Type': 'application/json' },
});

api.interceptors.request.use((config: InternalAxiosRequestConfig) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response: AxiosResponse) => {
    // Unwrap canonical envelope if present: { success, data } → data.
    const body = response.data;
    if (
      body &&
      typeof body === 'object' &&
      'success' in body &&
      'data' in body &&
      (body as ApiEnvelope<unknown>).success === true
    ) {
      response.data = (body as ApiSuccess<unknown>).data;
    }
    return response;
  },
  async (error: AxiosError<ApiError>) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & { _retry?: boolean };

    if (
      error.response?.status === 401 &&
      !originalRequest._retry &&
      !NO_REFRESH.some((path) => originalRequest.url?.startsWith(path))
    ) {
      originalRequest._retry = true;
      let tokens: Tokens | null = null;
      try {
        tokens = await performRefresh();
      } catch {
        // performRefresh re-throws on transient failures (5xx / network).
        // Don't bounce the user — just surface the original 401.
        return Promise.reject(error);
      }
      if (tokens?.accessToken) {
        originalRequest.headers.Authorization = `Bearer ${tokens.accessToken}`;
        return api(originalRequest);
      }
      // Refresh token is genuinely invalid. Only interrupt someone who was
      // signed in; anonymous visitors just get the error.
      if (localStorage.getItem('token')) {
        localStorage.removeItem('token');
        localStorage.removeItem('refreshToken');
        navigateToLogin();
      }
    }

    return Promise.reject(error);
  }
);

/** Extract a human-readable message from any axios error. */
export const getErrorMessage = (error: unknown, fallback = 'Something went wrong'): string => {
  if (axios.isAxiosError<ApiError>(error)) {
    const body = error.response?.data;
    if (body && 'success' in body && body.success === false) {
      return body.error.message || fallback;
    }
  }
  if (error instanceof Error) return error.message;
  return fallback;
};

export const authApi = {
  login: (email: string, password: string) => api.post('/auth/login', { email, password }),
  register: (data: { email: string; password: string; username: string; firstName?: string; lastName?: string; phone?: string }) =>
    api.post('/auth/register', data),
  logout: (refreshToken?: string) => api.post('/auth/logout', { refreshToken }),
  refresh: (refreshToken: string) => api.post('/auth/refresh', { refreshToken }),
  forgotPassword: (email: string) => api.post('/auth/forgot-password', { email }),
  resetPassword: (token: string, password: string) => api.post('/auth/reset-password', { token, password }),
  verifyEmail: (token: string) => api.post('/auth/verify-email', { token }),
  me: () => api.get('/auth/me'),
};

export interface AddressInput {
  type?: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  isDefault?: boolean;
}

type Params = Record<string, unknown>;

export const userApi = {
  updateProfile: (data: { firstName?: string; lastName?: string; phone?: string; avatarUrl?: string | null }) =>
    api.put('/auth/users/profile', data),
  changePassword: (currentPassword: string, newPassword: string) =>
    api.post('/auth/change-password', { currentPassword, newPassword }),
  getAddresses: () => api.get('/users/me/addresses'),
  addAddress: (data: AddressInput) => api.post('/users/me/addresses', data),
  updateAddress: (id: string, data: Partial<AddressInput>) => api.put(`/users/me/addresses/${id}`, data),
  deleteAddress: (id: string) => api.delete(`/users/me/addresses/${id}`),
  setDefaultAddress: (id: string) => api.post(`/users/me/addresses/${id}/default`),
  getWishlists: () => api.get('/users/me/wishlists'),
  createWishlist: (name: string) => api.post('/users/me/wishlists', { name }),
  deleteWishlist: (id: string) => api.delete(`/users/me/wishlists/${id}`),
  addWishlistItem: (wishlistId: string, productId: string) =>
    api.post(`/users/me/wishlists/${wishlistId}/items`, { productId }),
  removeWishlistItem: (wishlistId: string, productId: string) =>
    api.delete(`/users/me/wishlists/${wishlistId}/items/${productId}`),
  getReviews: (productId: string, params?: Params) =>
    api.get(`/users/me/reviews/product/${productId}`, { params }),
  getMyReviews: () => api.get('/users/me/reviews/my-reviews'),
  createReview: (data: { productId: string; rating: number; title?: string; content: string; orderId?: string }) =>
    api.post('/users/me/reviews', data),
  deleteReview: (id: string) => api.delete(`/users/me/reviews/${id}`),
  markReviewHelpful: (id: string) => api.post(`/users/me/reviews/${id}/helpful`),
};

export const productApi = {
  getProducts: (params?: Params) => api.get('/products', { params }),
  getProduct: (id: string) => api.get(`/products/${id}`),
  getFeatured: (params?: Params) => api.get('/products/featured', { params }),
  getCategories: () => api.get('/categories'),
};

export const brandApi = {
  getBrands: (params?: Params) => api.get('/brands', { params }),
};

export const cartApi = {
  getCart: () => api.get('/carts'),
  initCart: () => api.post('/carts/init'),
  addItem: (data: { cartId: string; productId: string; quantity: number; variantId?: string }) =>
    api.post('/carts/items', data),
  updateItem: (cartId: string, itemId: string, data: { quantity: number }) =>
    api.put(`/carts/${cartId}/items/${itemId}`, data),
  removeItem: (cartId: string, itemId: string) => api.delete(`/carts/${cartId}/items/${itemId}`),
  clearCart: (cartId: string) => api.delete(`/carts/${cartId}/clear`),
  savedCarts: () => api.get('/saved-carts'),
  createSavedCart: (name: string, cartId: string) => api.post('/saved-carts', { name, cartId }),
  restoreSavedCart: (id: string) => api.post(`/saved-carts/${id}/restore`),
  deleteSavedCart: (id: string) => api.delete(`/saved-carts/${id}`),
};

export const orderApi = {
  getConfig: () => api.get('/orders/config'),
  getOrders: (params?: Params) => api.get('/orders', { params }),
  getOrder: (id: string) => api.get(`/orders/${id}`),
  createOrder: (data: {
    cartId: string;
    shippingAddressId: string;
    billingAddressId: string;
    shippingMethod?: 'standard' | 'express';
    notes?: string;
  }) => api.post('/orders', data),
  cancelOrder: (id: string) => api.post(`/orders/${id}/cancel`),
  requestReturn: (id: string, data: { items: { productId: string; quantity: number }[]; reason: string }) =>
    api.post(`/orders/${id}/return`, data),
};

export const paymentApi = {
  processPayment: (data: { orderId: string; paymentMethod: string }) => api.post('/payments/process', data),
  getPaymentByOrderId: (orderId: string) => api.get(`/payments/order/${orderId}`),
};

export const searchApi = {
  search: (query: string, params?: Params) => api.get('/search/products', { params: { q: query, ...params } }),
  suggestions: (query: string) => api.get('/search/suggestions', { params: { q: query } }),
  trending: () => api.get('/search/trending'),
};

export const notificationApi = {
  list: (params?: Params) => api.get('/notifications', { params }),
  markRead: (id: string) => api.put(`/notifications/${id}/read`),
  markAllRead: () => api.put('/notifications/read-all'),
  remove: (id: string) => api.delete(`/notifications/${id}`),
  clearAll: () => api.delete('/notifications'),
  preferences: () => api.get('/notifications/preferences'),
  updatePreferences: (data: { emailEnabled?: boolean; smsEnabled?: boolean; pushEnabled?: boolean }) =>
    api.put('/notifications/preferences', data),
};

export interface SettingInput {
  key: string;
  value: unknown;
  type?: string;
  category?: string;
  isPublic?: boolean;
}

export const adminApi = {
  getStats: (params?: Params) => api.get('/admin/dashboard/stats', { params }),
  getUsers: (params?: Params) => api.get('/admin/users', { params }),
  updateUser: (id: string, data: Params) => api.put(`/admin/users/${id}`, data),
  deleteUser: (id: string) => api.delete(`/admin/users/${id}`),
  approveSeller: (id: string) => api.post(`/admin/users/${id}/approve-seller`),
  rejectSeller: (id: string) => api.post(`/admin/users/${id}/reject-seller`),
  getProducts: (params?: Params) => api.get('/admin/products', { params }),
  updateProduct: (id: string, data: Params) => api.put(`/admin/products/${id}`, data),
  deleteProduct: (id: string) => api.delete(`/admin/products/${id}`),
  toggleProductActive: (id: string) => api.patch(`/admin/products/${id}/active`, {}),
  toggleProductFeatured: (id: string) => api.patch(`/admin/products/${id}/featured`, {}),
  getOrders: (params?: Params) => api.get('/admin/orders', { params }),
  updateOrderStatus: (id: string, status: string) => api.put(`/admin/orders/${id}/status`, { status }),
  cancelOrder: (id: string) => api.post(`/admin/orders/${id}/cancel`),
  getSettings: () => api.get('/admin/settings'),
  updateSettings: (settings: SettingInput[]) => api.put('/admin/settings', { settings }),
};

export const sellerApi = {
  becomeSeller: () => api.post('/sellers/request', {}),
  getStatus: () => api.get('/sellers/status'),
  getStats: () => api.get('/sellers/stats'),
  getOrders: (params?: Params) => api.get('/sellers/orders', { params }),
  getProducts: (params?: Params) => api.get('/sellers/products', { params }),
  createProduct: (data: Params) => api.post('/products', data),
  updateProduct: (id: string, data: Params) => api.put(`/products/${id}`, data),
  deleteProduct: (id: string) => api.delete(`/products/${id}`),
};

export default api;
