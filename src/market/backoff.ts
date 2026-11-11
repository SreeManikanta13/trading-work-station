/** Exponential backoff with ±20% jitter: ~1s, 2s, 4s … capped at `maxMs`. */
export function backoffDelay(attempt: number, baseMs = 1000, maxMs = 30_000, random = Math.random): number {
  const delay = Math.min(maxMs, baseMs * 2 ** attempt);
  return Math.round(delay * (0.8 + random() * 0.4));
}
