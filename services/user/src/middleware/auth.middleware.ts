import { Request, Response, NextFunction } from 'express';
import { IdentityCache } from '@ecommerce/inter-service';
import { ForbiddenError, UnauthorizedError } from '@ecommerce/common';
import { config } from '../config';
import { callService } from '../lib/service-client';

export interface AuthUser {
  userId: string;
  email: string;
  role: string;
  sellerStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  firstName?: string;
  lastName?: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

interface MeResponse {
  id: string;
  email: string;
  role?: string;
  sellerStatus?: AuthUser['sellerStatus'];
  firstName?: string;
  lastName?: string;
}

export const identityCache = new IdentityCache<AuthUser>();

const loadUser = async (authorization: string): Promise<AuthUser> => {
  const me = await callService<MeResponse>({
    baseURL: config.authService.url,
    method: 'GET',
    path: '/api/v1/auth/me',
    authorization,
  });
  return {
    userId: me.id,
    email: me.email,
    role: me.role || 'user',
    sellerStatus: me.sellerStatus || 'NONE',
    firstName: me.firstName,
    lastName: me.lastName,
  };
};

const resolveUser = async (req: Request): Promise<AuthUser | undefined> => {
  const { authorization } = req.headers;
  if (authorization?.startsWith('Bearer ')) {
    return identityCache.get(authorization, () => loadUser(authorization));
  }
  // Only a signed caller gets this far, and the gateway strips these headers
  // from client requests.
  const userId = req.headers['x-user-id'];
  if (typeof userId !== 'string' || !userId) return undefined;
  return {
    userId,
    email: (req.headers['x-user-email'] as string) || '',
    role: (req.headers['x-user-role'] as string) || 'user',
    sellerStatus: 'NONE',
  };
};

/** How to present the current caller to another service. */
export const callerOf = (req: AuthenticatedRequest) =>
  req.headers.authorization
    ? { authorization: req.headers.authorization }
    : { user: { id: req.user!.userId, role: req.user!.role, email: req.user!.email } };

export type Caller = ReturnType<typeof callerOf>;

export const authenticate = async (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    req.user = await resolveUser(req);
    if (!req.user) throw new UnauthorizedError('No token provided');
    next();
  } catch (error) {
    next(error);
  }
};

export const optionalAuth = async (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    req.user = await resolveUser(req);
  } catch {
    // Anonymous access is fine here, so a bad token is treated as no token.
  }
  next();
};

const requireThat =
  (allowed: (user: AuthUser) => boolean, message: string) =>
  (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
    if (!req.user) return next(new UnauthorizedError('Authentication required'));
    return next(allowed(req.user) ? undefined : new ForbiddenError(message));
  };

const isAdmin = (user: AuthUser) => user.role === 'admin';
const isSeller = (user: AuthUser) => user.sellerStatus === 'APPROVED';

export const requireAdmin = requireThat(isAdmin, 'Admin access required');
export const requireSeller = requireThat(isSeller, 'Seller access required');
export const requireAdminOrSeller = requireThat(
  (user) => isAdmin(user) || isSeller(user),
  'Admin or Seller access required'
);
