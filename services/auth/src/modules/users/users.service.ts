import { userRepository, sessionRepository } from '../../repositories';
import { NotFoundError } from '@ecommerce/common';
import { logger } from '../../lib/logger';
import { toUserResponse } from '../../utils/user-response';
import type { UserResponse } from '../auth/auth.types';
import type { UpdateProfileInput } from './users.validator';

export class UsersService {
  async getProfile(userId: string): Promise<UserResponse> {
    return toUserResponse(await this.requireUser(userId));
  }

  async updateProfile(userId: string, input: UpdateProfileInput): Promise<UserResponse> {
    await this.requireUser(userId);

    const { firstName, lastName, phone, avatarUrl } = input;
    const updatedUser = await userRepository.update(userId, { firstName, lastName, phone, avatarUrl });

    logger.info('Profile updated', { userId });

    return toUserResponse(updatedUser);
  }

  async deactivateAccount(userId: string): Promise<void> {
    await this.requireUser(userId);

    await userRepository.update(userId, { isActive: false });
    await sessionRepository.deleteByUserId(userId);

    logger.info('Account deactivated', { userId });
  }

  private async requireUser(userId: string) {
    const user = await userRepository.findById(userId);
    if (!user || !user.isActive) {
      throw new NotFoundError('User');
    }
    return user;
  }
}

export const usersService = new UsersService();
