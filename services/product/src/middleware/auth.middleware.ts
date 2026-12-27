import { Request, Response, NextFunction } from 'express';
import axios from 'axios';
import { ForbiddenError, ServiceUnavailableError, UnauthorizedError } from '@ecommerce/common';
import { IdentityCache, SIGNATURE_INVALID } from '@ecommerce/inter-service';
import { config } from '../config';
import { buildSignedHeaders } from '../lib/inter-service';

const ME_PATH = '/api/v1/auth/me';

export interface AuthUser {
  userId: string;
  email: string;
  role: string;
  sellerStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

const identities = new IdentityCache<AuthUser>();

const fetchIdentity = async (token: string): Promise<AuthUser> => {
  const response = await axios.get(`${config.authService.url}${ME_PATH}`, {
    timeout: 5000,
    headers: {
      ...buildSignedHeaders({ method: 'GET', path: ME_PATH, body: '' }),
      Authorization: `Bearer ${token}`,
    },
  });
  const me = response.data.data;
  return {
    userId: me.id,
    email: me.email,
    role: me.role || me.roles?.[0] || 'user',
    sellerStatus: me.sellerStatus || 'NONE',
  };
};

/**
 * Resolves the caller from the bearer token, else from the x-user-* headers.
 * Those headers are trustworthy only because verifyInterService has already
 * proved that the request was signed by the gateway or another service.
 */
const resolveUser = async (req: Request): Promise<AuthUser | undefined> => {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    const token = header.substring(7);
    return identities.get(token, () => fetchIdentity(token));
  }
  const userId = req.headers['x-user-id'] as string | undefined;
  if (userId) {
    return {
      userId,
      email: (req.headers['x-user-email'] as string) || '',
      role: (req.headers['x-user-role'] as string) || 'user',
      sellerStatus: 'NONE',
    };
  }
  return undefined;
};

export const authenticate = async (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const user = await resolveUser(req);
    if (!user) throw new UnauthorizedError('No token provided');
    req.user = user;
    next();
  } catch (error) {
    if (!axios.isAxiosError?.(error)) return next(error);
    const status = error.response?.status;
    // A rejected signature is our misconfiguration, not the caller's 401.
    const signatureRejected = error.response?.data?.error?.code === SIGNATURE_INVALID;
    if (!signatureRejected && (status === 401 || status === 403 || status === 404)) {
      return next(new UnauthorizedError('Invalid or expired token'));
    }
    next(new ServiceUnavailableError('Authentication service is unavailable'));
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
    // A bad token on a public route just means an anonymous caller.
  }
  next();
};

export const requireAdmin = (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  if (!req.user) return next(new UnauthorizedError('Authentication required'));
  if (req.user.role !== 'admin') return next(new ForbiddenError('Admin access required'));
  next();
};

export const requireAdminOrSeller = (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  if (!req.user) return next(new UnauthorizedError('Authentication required'));
  if (req.user.role !== 'admin' && req.user.sellerStatus !== 'APPROVED') {
    return next(new ForbiddenError('Admin or seller access required'));
  }
  next();
};
