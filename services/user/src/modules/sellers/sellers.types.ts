export interface SellerStatusResponse {
  sellerStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface SellerRequest {
  id: string;
  email: string;
  username: string;
  firstName: string;
  lastName: string;
  sellerStatus: string;
  createdAt: Date;
}

export interface SellerOrderStats {
  totalOrders: number;
  totalRevenue: number;
  paidRevenue: number;
  pendingRevenue: number;
  pendingOrders: number;
}

export interface SellerStats {
  totalProducts: number;
  totalOrders: number;
  totalRevenue: number;
  pendingOrders: number;
}

export interface SellerEarnings {
  totalRevenue: number;
  paidRevenue: number;
  pendingRevenue: number;
}
