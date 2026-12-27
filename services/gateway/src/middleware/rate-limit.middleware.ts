import { Request, Response, NextFunction } from 'express';
import { getRedis, isRedisAvailable } from '../shared/redis/redis.client';
import { config } from '../config';
import { RateLimitError } from '@ecommerce/common';
import { logger } from '../lib/logger';

interface RateLimitEntry {
  count: number;
  resetTime: number;
}

const memoryStore = new Map<string, RateLimitEntry>();

const cleanExpiredEntries = () => {
  const now = Date.now();
  for (const [key, entry] of memoryStore.entries()) {
    if (entry.resetTime < now) {
      memoryStore.delete(key);
    }
  }
};

setInterval(cleanExpiredEntries, 60000).unref();

export interface RateLimitOptions {
  windowMs?: number;
  maxRequests?: number;
  keyGenerator?: (req: Request) => string;
}

export const rateLimitMiddleware = (options: RateLimitOptions = {}) => {
  const {
    windowMs = config.rateLimit.windowMs,
    maxRequests = config.rateLimit.maxRequests,
    // Per client across all paths. Never key on a client-supplied header: a
    // fresh value would be a fresh allowance.
    keyGenerator = (req: Request) => `ip:${req.ip}`,
  } = options;

  const windowSeconds = Math.ceil(windowMs / 1000);

  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const key = `rate_limit:${keyGenerator(req)}`;
      const endpoint = req.path;
      const redis = getRedis();
      const useRedis = redis && isRedisAvailable();

      if (useRedis) {
        // One round trip, and atomic: concurrent requests cannot slip past.
        const results = await redis.multi().incr(key).expire(key, windowSeconds, 'NX').exec();
        const count = Number(results?.[0]?.[1] ?? 0);

        if (count > maxRequests) {
          logger.warn(`Rate limit exceeded for key: ${key}, endpoint: ${endpoint}`);
          throw new RateLimitError(`Too many requests. Limit: ${maxRequests} per ${windowSeconds}s`);
        }

        const remaining = maxRequests - count;
        res.setHeader('X-RateLimit-Limit', maxRequests.toString());
        res.setHeader('X-RateLimit-Remaining', Math.max(0, remaining).toString());
        res.setHeader('X-RateLimit-Reset', (Date.now() + windowMs).toString());
      } else {
        const now = Date.now();
        const entry = memoryStore.get(key);

        if (entry && entry.resetTime > now) {
          if (entry.count >= maxRequests) {
            logger.warn(`Rate limit exceeded (memory) for key: ${key}, endpoint: ${endpoint}`);
            throw new RateLimitError(`Too many requests. Limit: ${maxRequests} per ${windowSeconds}s`);
          }
          entry.count++;
        } else {
          memoryStore.set(key, { count: 1, resetTime: now + windowMs });
        }

        const currentEntry = memoryStore.get(key);
        const remaining = maxRequests - (currentEntry?.count || 0);
        res.setHeader('X-RateLimit-Limit', maxRequests.toString());
        res.setHeader('X-RateLimit-Remaining', Math.max(0, remaining).toString());
        res.setHeader('X-RateLimit-Reset', (Date.now() + windowMs).toString());
      }

      next();
    } catch (error) {
      next(error);
    }
  };
};
