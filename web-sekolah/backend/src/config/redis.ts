// src/config/redis.ts
import { createClient } from 'redis';
import { logger } from './logger';

const redisClient = createClient({
  url: process.env.REDIS_URL || 'redis://localhost:6379',
  socket: {
    // Jangan retry tanpa henti bila Redis tidak tersedia — cache bersifat opsional.
    reconnectStrategy: (retries) => (retries > 3 ? false : Math.min(retries * 200, 1000)),
  },
});

redisClient.on('error', (err) => {
  logger.error('Redis Client Error:', err);
});

redisClient.on('connect', () => {
  logger.info('🔴 Redis connected successfully');
});

export const connectRedis = async (): Promise<void> => {
  if (redisClient.isOpen) return;
  try {
    await redisClient.connect();
  } catch (err) {
    // Redis opsional: server tetap jalan tanpa cache.
    logger.warn('Redis tidak tersedia, cache dinonaktifkan:', err);
  }
};

// Semua operasi cache bersifat graceful: bila Redis belum/tidak terhubung,
// kembalikan null / no-op alih-alih melempar error ke request.
export const cacheGet = async (key: string): Promise<string | null> => {
  if (!redisClient.isReady) return null;
  try {
    const value = await redisClient.get(key);
    return typeof value === 'string' ? value : null;
  } catch {
    return null;
  }
};

export const cacheSet = async (
  key: string,
  value: string,
  expireInSeconds: number = 3600
): Promise<void> => {
  if (!redisClient.isReady) return;
  try {
    await redisClient.set(key, value, { EX: expireInSeconds });
  } catch {
    /* cache opsional */
  }
};

export const cacheDelete = async (key: string): Promise<void> => {
  if (!redisClient.isReady) return;
  try {
    await redisClient.del(key);
  } catch {
    /* cache opsional */
  }
};

export const cacheDeletePattern = async (pattern: string): Promise<void> => {
  if (!redisClient.isReady) return;
  try {
    const keys = await redisClient.keys(pattern);
    if (keys.length > 0) {
      await redisClient.del(keys);
    }
  } catch {
    /* cache opsional */
  }
};

export default redisClient;
