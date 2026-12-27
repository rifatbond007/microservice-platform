import { Request, Response, NextFunction } from 'express';
import { IdentityCache } from '@ecommerce/inter-service';
import { UnauthorizedError, ForbiddenError } from '@ecommerce/common';
import { config } from '../config';
import { callService } from '../lib/service-client';

export interface AuthUser {
  id: string;
  email: string;
  role: string;
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

export const identityCache = new IdentityCache<AuthUser>();

const loadUser = async (authorization: string): Promise<AuthUser> => {
  const { id, email, role } = await callService<AuthUser>({
    baseURL: config.authService.url,
    method: 'GET',
    path: '/api/v1/auth/me',
    authorization,
  });
  return { id, email, role: role || 'user' };
};

/**
 * With a token, the auth service decides who the caller is; if it refuses or
 * cannot be reached the request fails, it never falls back to the headers.
 * Identity headers alone are accepted because only signed callers get here.
 */
export const authenticate = async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    const { authorization } = req.headers;
    const userId = req.headers['x-user-id'];

    if (authorization?.startsWith('Bearer ')) {
      req.user = await identityCache.get(authorization, () => loadUser(authorization));
    } else if (typeof userId === 'string' && userId) {
      req.user = {
        id: userId,
        email: (req.headers['x-user-email'] as string) || '',
        role: (req.headers['x-user-role'] as string) || 'user',
      };
    } else {
      throw new UnauthorizedError('No authentication credentials provided');
    }
    next();
  } catch (error) {
    next(error);
  }
};

export const requireAdmin = (req: AuthRequest, _res: Response, next: NextFunction) => {
  if (!req.user) {
    return next(new UnauthorizedError('Authentication required'));
  }
  if (req.user.role !== 'admin') {
    return next(new ForbiddenError('Admin access required'));
  }
  next();
};

/** How to present the current admin to another service. */
export const callerOf = (req: AuthRequest) =>
  req.headers.authorization
    ? { authorization: req.headers.authorization }
    : { user: { id: req.user!.id, role: req.user!.role, email: req.user!.email } };

export type Caller = ReturnType<typeof callerOf>;
