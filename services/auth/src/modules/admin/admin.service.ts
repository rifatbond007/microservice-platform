import { ConflictError, NotFoundError } from '@ecommerce/common';
import { userRepository, sessionRepository } from '../../repositories';
import { logger } from '../../lib/logger';
import { toUserResponse } from '../../utils/user-response';
import type { ListUsersQuery, StatsPeriod, UpdateUserInput } from './admin.validator';

const PERIOD_DAYS: Record<StatsPeriod, number> = { day: 1, week: 7, month: 30, year: 365 };

export class AdminService {
  async listUsers(query: ListUsersQuery) {
    const { page, limit } = query;
    const { users, total } = await userRepository.list(query);
    return {
      users: users.map(toUserResponse),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    };
  }

  async getUser(id: string) {
    return toUserResponse(await this.requireUser(id));
  }

  async updateUser(actorId: string, id: string, input: UpdateUserInput) {
    const user = await this.requireUser(id);
    const { firstName, lastName, phone, role, isActive } = input;

    if (actorId === id && ((role && role !== 'admin') || isActive === false)) {
      throw new ConflictError('You cannot demote or deactivate your own account');
    }

    const updated = await userRepository.update(id, { firstName, lastName, phone, role, isActive });

    if ((role && role !== user.role) || isActive === false) {
      await sessionRepository.deleteByUserId(id);
    }

    logger.info('User updated by admin', { actorId, userId: id, role, isActive });
    return toUserResponse(updated);
  }

  /** Accounts are deactivated, not erased: orders and reviews still refer to them. */
  async deactivateUser(actorId: string, id: string) {
    return this.updateUser(actorId, id, { isActive: false });
  }

  async getStats(period: StatsPeriod) {
    const since = new Date(Date.now() - PERIOD_DAYS[period] * 24 * 60 * 60 * 1000);
    const [total, fresh] = await Promise.all([
      userRepository.countCreatedSince(),
      userRepository.countCreatedSince(since),
    ]);
    return { total, new: fresh };
  }

  private async requireUser(id: string) {
    const user = await userRepository.findById(id);
    if (!user) throw new NotFoundError('User');
    return user;
  }
}

export const adminService = new AdminService();
