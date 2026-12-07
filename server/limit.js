// Minimal in-memory rate limiter (per process) for auth and AI endpoints.
const buckets = new Map();

export function rateLimit({ windowMs = 60_000, max = 30, key = 'default' } = {}) {
  return (req, res, next) => {
    const identity = req.user?.id || req.ip || 'anon';
    const bucketKey = `${key}:${identity}`;
    const nowMs = Date.now();
    const entry = buckets.get(bucketKey) || { count: 0, reset: nowMs + windowMs };
    if (nowMs > entry.reset) {
      entry.count = 0;
      entry.reset = nowMs + windowMs;
    }
    entry.count += 1;
    buckets.set(bucketKey, entry);
    if (entry.count > max) {
      res.status(429).json({ error: 'rate_limited', message: 'Too many requests. Please slow down.' });
      return;
    }
    next();
  };
}

setInterval(() => {
  const nowMs = Date.now();
  for (const [k, v] of buckets) if (nowMs > v.reset) buckets.delete(k);
}, 120_000).unref();
