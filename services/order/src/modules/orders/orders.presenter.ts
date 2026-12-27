/** Database rows to API JSON: Decimal columns become numbers. */
const presentItem = (item: any) => ({
  id: item.id,
  productId: item.productId,
  variantId: item.variantId ?? null,
  sku: item.sku,
  name: item.name,
  imageUrl: item.imageUrl ?? null,
  quantity: item.quantity,
  unitPrice: Number(item.unitPrice),
  totalPrice: Number(item.totalPrice),
});

export const presentReturn = (row: any) => ({
  id: row.id,
  orderId: row.orderId,
  orderItemId: row.orderItemId,
  quantity: row.quantity,
  reason: row.reason,
  status: row.status,
  refundAmount: row.refundAmount == null ? null : Number(row.refundAmount),
  createdAt: row.createdAt,
});

export const presentOrder = (order: any) => ({
  id: order.id,
  orderNumber: order.orderNumber,
  status: order.status,
  financialStatus: order.financialStatus,
  fulfillmentStatus: order.fulfillmentStatus,
  subtotal: Number(order.subtotal),
  taxTotal: Number(order.taxTotal),
  shippingTotal: Number(order.shippingTotal),
  discountTotal: Number(order.discountTotal),
  total: Number(order.total),
  currency: order.currency,
  shippingMethod: order.shippingMethod ?? null,
  notes: order.notes ?? null,
  items: (order.items ?? []).map(presentItem),
  shippingAddress: order.shippingAddress ?? null,
  statusHistory: order.statusHistory ?? [],
  ...(order.returns && { returns: order.returns.map(presentReturn) }),
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
});

export const presentAdminOrder = (order: any) => ({
  ...presentOrder(order),
  userId: order.userId,
  userEmail: order.userEmail ?? null,
});

/** `items` holds only this seller's lines, and `total` is their sum. */
export const presentSellerOrder = (order: any) => {
  const items = (order.items ?? []).map(presentItem);
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    status: order.status,
    financialStatus: order.financialStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    currency: order.currency,
    total: Math.round(items.reduce((sum: number, item: { totalPrice: number }) => sum + item.totalPrice, 0) * 100) / 100,
    items,
    createdAt: order.createdAt,
  };
};
