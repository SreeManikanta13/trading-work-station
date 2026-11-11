import { RateLimitedError } from '../binance/restClient';
import { backoffDelay } from '../backoff';

/** Delay before retrying a failed REST call: Retry-After for rate limits, otherwise backoff. */
export function retryDelay(error: unknown, attempt: number): number {
  if (error instanceof RateLimitedError) return error.retryAfterMs;
  return backoffDelay(attempt);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}
