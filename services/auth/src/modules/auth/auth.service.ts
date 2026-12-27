import bcrypt from 'bcrypt';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../../config';
import {
  userRepository,
  sessionRepository,
  loginAttemptRepository,
} from '../../repositories';
import {
  generateAccessToken,
  generateRefreshToken,
  verifyRefreshToken,
  hashToken,
  JwtPayload,
} from '../../utils/jwt';
import {
  sendVerificationEmail,
  sendPasswordResetEmail,
} from '../../utils/email';
import {
  AppError,
  ConflictError,
  NotFoundError,
  UnauthorizedError,
} from '@ecommerce/common';
import { logger } from '../../lib/logger';
import { eventBus } from '../../lib/events';
import { toUserResponse } from '../../utils/user-response';
import type {
  RegisterInput,
  LoginInput,
  AuthResponse,
  RegisterResponse,
  UserResponse,
  AuthTokens,
} from './auth.types';

const VERIFICATION_TTL_MS = 24 * 60 * 60 * 1000;
const normalizeEmail = (email: string) => email.trim().toLowerCase();

export class AuthService {
  async register(input: RegisterInput, ipAddress?: string, userAgent?: string): Promise<RegisterResponse> {
    const { password, username, firstName, lastName, phone } = input;
    const email = normalizeEmail(input.email);

    try {
      if (await userRepository.existsByEmail(email)) {
        throw new ConflictError('Email already registered');
      }

      if (await userRepository.existsByUsername(username)) {
        throw new ConflictError('Username already taken');
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error('Failed to check user existence', {
        message: error instanceof Error ? error.message : String(error),
        code: (error as { code?: string })?.code,
        stack: error instanceof Error ? error.stack : undefined,
      });
      throw new AppError(503, 'DATABASE_ERROR', 'Unable to process registration at this time');
    }

    let passwordHash: string;
    try {
      passwordHash = await bcrypt.hash(password, config.bcrypt.saltRounds);
    } catch (error) {
      logger.error('Failed to hash password', { error });
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to process registration');
    }

    const verificationToken = uuidv4();

    // Registration never grants admin: anyone could claim the admin address
    // first. Admins are promoted with scripts/promote-admin.
    const role = 'user';

    let user: any;
    try {
      user = await userRepository.create({
        email,
        passwordHash,
        username,
        firstName,
        lastName,
        phone,
        role,
      });
    } catch (error) {
      if (error instanceof AppError) throw error;
      if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictError('Email or username already taken');
      }
      logger.error('Failed to create user', { error, email });
      throw new AppError(500, 'DATABASE_ERROR', 'Failed to create user account');
    }

    try {
      if (config.nodeEnv === 'development') {
        await userRepository.update(user.id, { verificationToken: null, verificationTokenExpires: null, isVerified: true });
        user.isVerified = true;
      } else {
        await userRepository.update(user.id, {
          verificationToken,
          verificationTokenExpires: new Date(Date.now() + VERIFICATION_TTL_MS),
        });

        try {
          await sendVerificationEmail({
            email: user.email,
            username: user.username,
            token: verificationToken,
          });
        } catch (error) {
          logger.warn('Failed to send verification email, user still registered', { userId: user.id });
        }
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.error('Failed to update user after creation', { error, userId: user.id });
    }

    // A session before verification would let anyone act under someone
    // else's address.
    const tokens = user.isVerified
      ? await this.generateTokens(user.id, user.email, role, ipAddress, userAgent)
      : undefined;

    logger.info('User registered', { userId: user.id, email: user.email, role });

    eventBus.publish('user.registered', {
      userId: user.id,
      email: user.email,
      username: user.username,
    });

    return {
      user: toUserResponse(user),
      tokens,
    };
  }

  async login(input: LoginInput, ipAddress?: string, userAgent?: string): Promise<AuthResponse> {
    const { password } = input;
    const email = normalizeEmail(input.email);

    const user = await userRepository.findByEmail(email);

    if (!user) {
      await loginAttemptRepository.create({
        email,
        ipAddress: ipAddress || 'unknown',
        success: false,
        userAgent,
      });
      throw new UnauthorizedError('Invalid email or password');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new UnauthorizedError('Account is locked. Please try again later.');
    }

    const isPasswordValid = await bcrypt.compare(password, user.passwordHash);

    if (!isPasswordValid) {
      // An expired lock starts a fresh count, otherwise one more typo would
      // lock the account again straight away.
      const lockExpired = Boolean(user.lockedUntil);
      const failedAttempts = lockExpired ? 1 : user.failedLoginAttempts + 1;
      let lockUntil: Date | undefined;

      if (failedAttempts >= config.security.maxFailedLoginAttempts) {
        lockUntil = new Date(Date.now() + config.security.lockoutDurationMinutes * 60 * 1000);
      }

      if (lockExpired) {
        await userRepository.update(user.id, { failedLoginAttempts: 1, lockedUntil: null });
      } else {
        await userRepository.incrementFailedLoginAttempts(user.id, lockUntil);
      }

      await loginAttemptRepository.create({
        email,
        ipAddress: ipAddress || 'unknown',
        success: false,
        userAgent,
      });

      if (lockUntil) {
        throw new UnauthorizedError('Account is locked due to too many failed attempts');
      }

      throw new UnauthorizedError('Invalid email or password');
    }

    // Account state is only revealed to someone who knows the password.
    if (!user.isActive) {
      throw new UnauthorizedError('Account is disabled');
    }

    if (!user.isVerified && config.nodeEnv !== 'development') {
      throw new UnauthorizedError('Please verify your email before logging in');
    }

    await userRepository.resetFailedLoginAttempts(user.id);

    await loginAttemptRepository.create({
      email,
      ipAddress: ipAddress || 'unknown',
      success: true,
      userAgent,
    });

    const tokens = await this.generateTokens(user.id, user.email, user.role || 'user', ipAddress, userAgent);

    logger.info('User logged in', { userId: user.id, email: user.email });

    return {
      user: toUserResponse(user),
      tokens,
    };
  }

  async refreshToken(refreshToken: string, ipAddress?: string, userAgent?: string): Promise<AuthTokens> {
    const decoded = verifyRefreshToken(refreshToken);
    const tokenHash = await hashToken(refreshToken);

    // Single use: only one caller can consume the session, so a replayed
    // token is rejected even when both requests arrive together.
    if (!(await sessionRepository.consume(tokenHash, decoded.userId))) {
      throw new UnauthorizedError('Invalid or expired refresh token');
    }

    const user = await userRepository.findById(decoded.userId);

    if (!user || !user.isActive) {
      throw new UnauthorizedError('User not found or inactive');
    }

    if (!user.isVerified && config.nodeEnv !== 'development') {
      throw new UnauthorizedError('Please verify your email before logging in');
    }

    return this.generateTokens(user.id, user.email, user.role || 'user', ipAddress, userAgent);
  }

  async logout(userId: string, refreshToken?: string): Promise<void> {
    if (refreshToken) {
      const tokenHash = await hashToken(refreshToken);
      await sessionRepository.deleteByTokenHash(tokenHash, userId);
    } else {
      await sessionRepository.deleteByUserId(userId);
    }

    logger.info('User logged out', { userId });
  }

  async changePassword(userId: string, currentPassword: string, newPassword: string): Promise<void> {
    const user = await userRepository.findById(userId);

    if (!user) {
      throw new NotFoundError('User');
    }

    const isPasswordValid = await bcrypt.compare(currentPassword, user.passwordHash);

    if (!isPasswordValid) {
      throw new UnauthorizedError('Current password is incorrect');
    }

    const newPasswordHash = await bcrypt.hash(newPassword, config.bcrypt.saltRounds);
    await userRepository.updatePassword(user.id, newPasswordHash);

    await sessionRepository.deleteByUserId(userId);

    logger.info('Password changed', { userId });
  }

  async verifyEmail(token: string): Promise<void> {
    const user = await userRepository.findByVerificationToken(token);

    if (!user) {
      throw new UnauthorizedError('Invalid or expired verification token');
    }

    await userRepository.update(user.id, {
      isVerified: true,
      verificationToken: null,
      verificationTokenExpires: null,
    });

    logger.info('Email verified', { userId: user.id });
  }

  async forgotPassword(email: string): Promise<void> {
    const user = await userRepository.findByEmail(normalizeEmail(email));

    if (user && user.isActive) {
      const resetToken = uuidv4();
      const resetExpires = new Date(Date.now() + 60 * 60 * 1000);

      await userRepository.update(user.id, {
        resetPasswordToken: resetToken,
        resetPasswordExpires: resetExpires,
      });

      try {
        await sendPasswordResetEmail(user.email, resetToken);
      } catch (error) {
        logger.warn('Failed to send password reset email', { userId: user.id });
      }

      logger.info('Password reset requested', { userId: user.id, email: user.email });
    }
  }

  async resetPassword(token: string, password: string): Promise<void> {
    const user = await userRepository.findByResetPasswordToken(token);

    if (!user) {
      throw new UnauthorizedError('Invalid or expired reset token');
    }

    const passwordHash = await bcrypt.hash(password, config.bcrypt.saltRounds);
    await userRepository.updatePassword(user.id, passwordHash);
    if (!user.isVerified) {
      // The reset link was delivered to this address, which proves ownership.
      // It is also the way back in once a verification link has expired.
      await userRepository.update(user.id, {
        isVerified: true,
        verificationToken: null,
        verificationTokenExpires: null,
      });
    }

    await sessionRepository.deleteByUserId(user.id);

    logger.info('Password reset', { userId: user.id });
  }

  async getUserById(userId: string): Promise<UserResponse> {
    const user = await userRepository.findById(userId);

    // Every other service resolves callers here, so a disabled account or a
    // changed role takes effect without waiting for the token to expire.
    if (!user || !user.isActive) {
      throw new UnauthorizedError('Account not found or disabled');
    }

    return toUserResponse(user);
  }

  private async generateTokens(
    userId: string,
    email: string,
    role: string,
    ipAddress?: string,
    userAgent?: string
  ): Promise<AuthTokens> {
    const payload: Omit<JwtPayload, 'iat' | 'exp'> = {
      userId,
      email,
      role,
    };

    const accessToken = generateAccessToken(payload);
    const refreshToken = generateRefreshToken(payload);

    let tokenHash: string;
    try {
      tokenHash = await hashToken(refreshToken);
    } catch (error) {
      logger.error('Failed to hash refresh token', { error, userId });
      throw new AppError(500, 'INTERNAL_ERROR', 'Failed to create session');
    }

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    try {
      await sessionRepository.create({
        userId,
        tokenHash,
        ipAddress,
        userAgent,
        expiresAt,
      });
    } catch (error) {
      logger.error('Failed to create session', { error, userId });
      throw new AppError(503, 'SESSION_ERROR', 'Unable to create session, please try again');
    }

    return { accessToken, refreshToken };
  }

  async getSellerStatus(userId: string): Promise<string> {
    const user = await userRepository.findById(userId);
    if (!user) throw new NotFoundError('User');
    return user.sellerStatus || 'NONE';
  }

  async requestSeller(userId: string): Promise<void> {
    const user = await userRepository.findById(userId);
    if (!user) throw new NotFoundError('User');
    
    if (user.sellerStatus === 'PENDING') {
      throw new ConflictError('Seller request already pending');
    }
    if (user.sellerStatus === 'APPROVED') {
      throw new ConflictError('You are already a seller');
    }

    await userRepository.updateSellerStatus(userId, 'PENDING');
    logger.info('Seller request submitted', { userId });
  }

  async getSellerRequests() {
    return userRepository.findBySellerStatus('PENDING');
  }

  async approveSeller(userId: string): Promise<void> {
    const user = await userRepository.findById(userId);
    if (!user) throw new NotFoundError('User');

    if (user.sellerStatus !== 'PENDING') {
      throw new ConflictError('No pending seller request found');
    }

    await userRepository.updateSellerStatus(userId, 'APPROVED');
    logger.info('Seller approved', { userId });
  }

  async rejectSeller(userId: string): Promise<void> {
    const user = await userRepository.findById(userId);
    if (!user) throw new NotFoundError('User');

    if (user.sellerStatus !== 'PENDING') {
      throw new ConflictError('No pending seller request found');
    }

    await userRepository.updateSellerStatus(userId, 'REJECTED');
    logger.info('Seller request rejected', { userId });
  }
}

export const authService = new AuthService();
