import type { Prisma, SellerStatus } from '@prisma/auth';
import prisma from './prisma.client';

export interface CreateUserData {
  email: string;
  passwordHash: string;
  username: string;
  firstName: string;
  lastName: string;
  phone?: string;
  role?: string;
}

export interface UpdateUserData {
  firstName?: string;
  lastName?: string;
  phone?: string;
  avatarUrl?: string | null;
  role?: string;
  sellerStatus?: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  isActive?: boolean;
  isVerified?: boolean;
  verificationToken?: string | null;
  verificationTokenExpires?: Date | null;
  resetPasswordToken?: string | null;
  resetPasswordExpires?: Date | null;
  failedLoginAttempts?: number;
  lockedUntil?: Date | null;
  lastLoginAt?: Date;
}

export interface ListUsersFilter {
  page: number;
  limit: number;
  search?: string;
  role?: string;
  sellerStatus?: SellerStatus;
}

export class UserRepository {
  async findById(id: string) {
    return prisma.user.findUnique({
      where: { id },
      include: {
        roles: {
          include: {
            role: true,
          },
        },
      },
    });
  }

  /** `email` must be lowercase. Accounts created before emails were normalized still match. */
  async findByEmail(email: string) {
    const exact = await prisma.user.findUnique({ where: { email } });
    if (exact) return exact;
    const candidates = await prisma.user.findMany({
      where: { email: { equals: email, mode: 'insensitive' } },
      orderBy: { createdAt: 'asc' },
    });
    // ILIKE treats _ and % as wildcards, so compare again here.
    return candidates.find((user) => user.email.toLowerCase() === email) ?? null;
  }

  async list({ page, limit, search, role, sellerStatus }: ListUsersFilter) {
    const contains = { contains: search, mode: 'insensitive' as const };
    const where: Prisma.UserWhereInput = {
      role,
      sellerStatus,
      ...(search && {
        OR: [{ email: contains }, { username: contains }, { firstName: contains }, { lastName: contains }],
      }),
    };
    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit,
      }),
      prisma.user.count({ where }),
    ]);
    return { users, total };
  }

  async countCreatedSince(since?: Date) {
    return prisma.user.count({ where: since ? { createdAt: { gte: since } } : undefined });
  }

  async findByUsername(username: string) {
    return prisma.user.findUnique({
      where: { username },
    });
  }

  async findByVerificationToken(token: string) {
    return prisma.user.findFirst({
      where: { verificationToken: token, verificationTokenExpires: { gt: new Date() } },
    });
  }

  async findByResetPasswordToken(token: string) {
    return prisma.user.findFirst({
      where: {
        resetPasswordToken: token,
        resetPasswordExpires: {
          gt: new Date(),
        },
      },
    });
  }

  async create(data: CreateUserData) {
    return prisma.user.create({
      data: {
        email: data.email,
        passwordHash: data.passwordHash,
        username: data.username,
        firstName: data.firstName,
        lastName: data.lastName,
        phone: data.phone,
        role: data.role || 'user',
      },
    });
  }

  async update(id: string, data: UpdateUserData) {
    return prisma.user.update({
      where: { id },
      data,
    });
  }

  async updatePassword(id: string, passwordHash: string) {
    return prisma.user.update({
      where: { id },
      data: {
        passwordHash,
        resetPasswordToken: null,
        resetPasswordExpires: null,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });
  }

  async incrementFailedLoginAttempts(id: string, lockUntil?: Date) {
    return prisma.user.update({
      where: { id },
      data: {
        failedLoginAttempts: { increment: 1 },
        ...(lockUntil && { lockedUntil: lockUntil }),
      },
    });
  }

  async resetFailedLoginAttempts(id: string) {
    return prisma.user.update({
      where: { id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
      },
    });
  }

  async findBySellerStatus(status: 'PENDING' | 'APPROVED' | 'REJECTED') {
    return prisma.user.findMany({
      where: { sellerStatus: status },
      select: {
        id: true,
        email: true,
        username: true,
        firstName: true,
        lastName: true,
        sellerStatus: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateSellerStatus(id: string, status: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED') {
    return prisma.user.update({
      where: { id },
      data: { sellerStatus: status },
    });
  }

  async delete(id: string) {
    return prisma.user.delete({
      where: { id },
    });
  }

  async existsByEmail(email: string): Promise<boolean> {
    return (await this.findByEmail(email)) !== null;
  }

  async existsByUsername(username: string): Promise<boolean> {
    const user = await prisma.user.findUnique({
      where: {
        username,  // Use the username parameter
      },
      select: {
        id: true,
      },
    });
    return !!user;
  }
}

export const userRepository = new UserRepository();
