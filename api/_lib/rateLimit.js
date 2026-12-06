import contract from './contract.js';

const hits = new Map();

/**
 * In-memory per-IP sliding-window rate limiter.
 * @param {string} ip
 * @param {number} [now]
 * @returns {{ allowed: boolean, retryAfterSeconds: number }}
 */
export function checkRateLimit(ip, now = Date.now()) {
  const { windowMs, maxRequests } = contract.RATE_LIMIT;
  const key = ip || 'unknown';
  const cutoff = now - windowMs;

  const timestamps = (hits.get(key) || []).filter((ts) => ts > cutoff);

  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    hits.set(key, timestamps);
    return { allowed: false, retryAfterSeconds };
  }

  timestamps.push(now);
  hits.set(key, timestamps);

  // Opportunistic cleanup of stale IPs
  if (hits.size > 500) {
    for (const [k, list] of hits.entries()) {
      const fresh = list.filter((ts) => ts > cutoff);
      if (fresh.length === 0) hits.delete(k);
      else hits.set(k, fresh);
    }
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export function resetRateLimit() {
  hits.clear();
}

