const WINDOW_MS = 10_000;
const MAX_MESSAGES_PER_WINDOW = 5;

const buckets = new Map<string, number[]>();

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
}

/**
 * Sliding-window rate limiter enforcing 5 messages per 10 seconds per user per match.
 */
export const checkChatRateLimit = (
  userId: string,
  matchId: string
): RateLimitResult => {
  const key = `${matchId}:${userId}`;
  const now = Date.now();
  const windowStart = now - WINDOW_MS;

  const timestamps = (buckets.get(key) ?? []).filter((ts) => ts > windowStart);

  if (timestamps.length >= MAX_MESSAGES_PER_WINDOW) {
    const oldest = timestamps[0];
    const retryAfterMs = Math.max(0, oldest + WINDOW_MS - now);
    buckets.set(key, timestamps);

    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMs / 1000)),
      remaining: 0,
    };
  }

  timestamps.push(now);
  buckets.set(key, timestamps);

  return {
    allowed: true,
    retryAfterSeconds: 0,
    remaining: MAX_MESSAGES_PER_WINDOW - timestamps.length,
  };
};

export const resetRateLimiter = (): void => {
  buckets.clear();
};
