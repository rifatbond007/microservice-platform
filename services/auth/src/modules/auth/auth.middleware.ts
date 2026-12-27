import { Request, Response, NextFunction } from 'express';
import { verifyAccessToken, JwtPayload } from '../../utils/jwt';
import { ForbiddenError, UnauthorizedError } from '@ecommerce/common';
import { userRepository } from '../../repositories';

export interface AuthenticatedRequest extends Request {
  user?: JwtPayload;
}

export const authenticate = (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedError('No token provided');
    }

    const token = authHeader.substring(7);
    const decoded = verifyAccessToken(token);

    req.user = decoded;
    next();
  } catch (error) {
    next(error);
  }
};

export const optionalAuth = (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    const authHeader = req.headers.authorization;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      const token = authHeader.substring(7);
      const decoded = verifyAccessToken(token);
      req.user = decoded;
    }
  } catch {
    // Ignore errors for optional auth
  }
  next();
};

/** Checks the stored role, so a demoted admin loses access before the token expires. */
export const requireAdmin = async (
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) => {
  try {
    if (!req.user) {
      throw new UnauthorizedError('Authentication required');
    }
    const user = await userRepository.findById(req.user.userId);
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Account not found or disabled');
    }
    if (user.role !== 'admin') {
      throw new ForbiddenError('Admin access required');
    }
    next();
  } catch (error) {
    next(error);
  }
};
