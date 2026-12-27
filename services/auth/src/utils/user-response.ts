import type { User } from '@prisma/auth';
import type { UserResponse } from '../modules/auth/auth.types';

/** The only shape in which a user row leaves this service. */
export const toUserResponse = (user: User): UserResponse => {
  const role = user.role || 'user';
  return {
    id: user.id,
    email: user.email,
    username: user.username,
    firstName: user.firstName,
    lastName: user.lastName,
    phone: user.phone,
    avatarUrl: user.avatarUrl,
    role,
    sellerStatus: user.sellerStatus || 'NONE',
    isActive: user.isActive,
    isVerified: user.isVerified,
    roles: [role],
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
};
