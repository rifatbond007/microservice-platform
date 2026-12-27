import { Request, Response, NextFunction } from 'express';
import axios from 'axios';
import { config } from '../config';
import { ForbiddenError, ServiceUnavailableError, UnauthorizedError } from '@ecommerce/common';
import { IdentityCache, SIGNATURE_INVALID } from '@ecommerce/inter-service';
import { buildServiceRequest } from '../lib/inter-service';

export interface AuthUser {
  userId: string;
  email: string;
  role: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

const identities = new IdentityCache<AuthUser>();

async function fetchIdentity(authorization: string): Promise<AuthUser> {
  try {
    // Signed, because the auth service rejects unsigned calls to /me.
    const response = await axios.request({
      baseURL: config.authService.url,
      timeout: 5000,
      ...buildServiceRequest({ method: 'GET', path: '/api/v1/auth/me', authorization }),
    });
    const user = response.data.data;
    return { userId: user.id, email: user.email, role: user.role || user.roles?.[0] || 'user' };
  } catch (error) {
    if (axios.isAxiosError(error)) {
      // A rejected signature is our misconfiguration, not the caller's 401.
      const signatureRejected = error.response?.data?.error?.code === SIGNATURE_INVALID;
      if (!signatureRejected && [401, 403, 404].includes(error.response?.status ?? 0)) {
        throw new UnauthorizedError('Invalid or expired token');
      }
      throw new ServiceUnavailableError('Auth service is unavailable');
    }
    throw error;
  }
}

/** The bearer token wins; otherwise the identity headers of a signed caller. */
async function resolveUser(req: Request): Promise<AuthUser | undefined> {
  const { authorization } = req.headers;
  if (authorization?.startsWith('Bearer ')) {
    return identities.get(authorization, () => fetchIdentity(authorization));
  }
  const userId = req.headers['x-user-id'] as string | undefined;
  if (!userId) return undefined;
  return {
    userId,
    email: (req.headers['x-user-email'] as string) || '',
    role: (req.headers['x-user-role'] as string) || 'user',
  };
}

export const authenticate = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  try {
    req.user = await resolveUser(req);
    if (!req.user) throw new UnauthorizedError('No token provided');
    next();
  } catch (error) {
    next(error);
  }
};

export const optionalAuth = async (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  try {
    req.user = await resolveUser(req);
  } catch {
    // Treated as anonymous.
  }
  next();
};

export const requireAdmin = (req: AuthenticatedRequest, _res: Response, next: NextFunction) => {
  if (!req.user) return next(new UnauthorizedError('No token provided'));
  if (req.user.role !== 'admin') return next(new ForbiddenError('Admin access required'));
  next();
};
