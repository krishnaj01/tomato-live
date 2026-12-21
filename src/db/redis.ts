import { Redis } from 'ioredis';

export function createRedis(url: string): Redis {
  // Fail requests quickly during an outage instead of queueing them for long.
  return new Redis(url, { maxRetriesPerRequest: 2, connectTimeout: 10_000 });
}
