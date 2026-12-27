export type { AuthenticatedRequest } from '../../middleware/auth.middleware';

export const ORDER_STATUSES = ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Allowed next statuses. Delivered and cancelled are final. */
export const STATUS_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ['confirmed', 'cancelled'],
  confirmed: ['processing', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

export const SHIPPING_RATES = { standard: 0, express: 10 } as const;
export type ShippingMethod = keyof typeof SHIPPING_RATES;

export interface CreateOrderInput {
  cartId: string;
  shippingAddressId: string;
  billingAddressId: string;
  shippingMethod?: ShippingMethod;
  notes?: string;
}

export interface UpdateOrderStatusInput {
  status: OrderStatus;
  note?: string;
}

export interface CreateReturnInput {
  reason: string;
  items: {
    productId: string;
    quantity: number;
  }[];
}
