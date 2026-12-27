import { Response, NextFunction } from 'express';
import { adminService } from './admin.service';
import type { ListUsersQuery, StatsPeriod } from './admin.validator';
import type { AuthenticatedRequest } from '../auth/auth.middleware';

const respond =
  (action: (req: AuthenticatedRequest) => Promise<unknown>) =>
  async (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    try {
      res.status(200).json({ success: true, data: await action(req) });
    } catch (error) {
      next(error);
    }
  };

export const adminController = {
  listUsers: respond((req) => adminService.listUsers(req.query as unknown as ListUsersQuery)),
  getUser: respond((req) => adminService.getUser(req.params.id)),
  updateUser: respond((req) => adminService.updateUser(req.user!.userId, req.params.id, req.body)),
  deactivateUser: respond((req) => adminService.deactivateUser(req.user!.userId, req.params.id)),
  getStats: respond((req) => adminService.getStats(req.query.period as StatsPeriod)),
};
