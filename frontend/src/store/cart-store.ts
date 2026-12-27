import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import axios from 'axios';
import { cartApi } from '@/lib/api';

interface CartItem {
  id: string;
  cartId: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  variantId?: string | null;
  productName?: string;
  productImage?: string | null;
  stock?: number | null;
}

interface CartState {
  cartId: string | null;
  items: CartItem[];
  isLoading: boolean;
  fetchCart: () => Promise<void>;
  initCart: () => Promise<string>;
  addItem: (productId: string, quantity: number, variantId?: string) => Promise<void>;
  updateItem: (itemId: string, quantity: number) => Promise<void>;
  removeItem: (itemId: string) => Promise<void>;
  clearCart: () => Promise<void>;
  reset: () => void;
  getTotal: () => number;
}

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      cartId: null,
      items: [],
      isLoading: false,

      fetchCart: async () => {
        set({ isLoading: true });
        try {
          const { data } = await cartApi.getCart();
          set({ cartId: data.id, items: data.items ?? [], isLoading: false });
        } catch (error) {
          // 404 means no cart yet. Anything else keeps what is on screen.
          const missing = axios.isAxiosError(error) && error.response?.status === 404;
          set(missing ? { cartId: null, items: [], isLoading: false } : { isLoading: false });
        }
      },

      initCart: async () => {
        const { data } = await cartApi.initCart();
        set({ cartId: data.id, items: data.items ?? [] });
        return data.id;
      },

      addItem: async (productId, quantity, variantId) => {
        set({ isLoading: true });
        try {
          const cartId = get().cartId ?? (await get().initCart());
          const { data } = await cartApi.addItem({ cartId, productId, quantity, variantId });
          set({ cartId: data.id, items: data.items ?? [], isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      updateItem: async (itemId, quantity) => {
        set({ isLoading: true });
        try {
          const cartId = get().cartId;
          if (!cartId) throw new Error('No cart');
          const { data } = await cartApi.updateItem(cartId, itemId, { quantity });
          set({ items: data.items ?? [], isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      removeItem: async (itemId) => {
        set({ isLoading: true });
        try {
          const cartId = get().cartId;
          if (!cartId) throw new Error('No cart');
          const { data } = await cartApi.removeItem(cartId, itemId);
          set({ items: data.items ?? [], isLoading: false });
        } catch (error) {
          set({ isLoading: false });
          throw error;
        }
      },

      clearCart: async () => {
        const cartId = get().cartId;
        if (cartId) {
          await cartApi.clearCart(cartId);
        }
        set({ items: [] });
      },

      reset: () => set({ cartId: null, items: [], isLoading: false }),

      getTotal: () => {
        return get().items.reduce((sum, item) => sum + (item.unitPrice || 0) * item.quantity, 0);
      },
    }),
    {
      name: 'cart-storage',
      partialize: (state) => ({ cartId: state.cartId, items: state.items }),
    }
  )
);