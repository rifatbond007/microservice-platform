import type { AuthUser } from '../middleware';

export type Caller = Pick<AuthUser, 'userId' | 'role'>;

export const isAdmin = (caller?: Caller): boolean => caller?.role === 'admin';

/** True for admins and for the seller who owns the product. */
export const canManage = (product: { sellerId: string | null }, caller?: Caller): boolean =>
  isAdmin(caller) || (caller !== undefined && product.sellerId === caller.userId);
