import axios, { isAxiosError, type AxiosInstance } from 'axios';
import type { z } from 'zod';
import { REST_HOSTS } from './config';
import {
  AggTradeListSchema,
  DepthSnapshotSchema,
  ExchangeInfoSchema,
  KlineListSchema,
  Ticker24hListSchema,
  type AggTradeRest,
  type DepthSnapshot,
  type ExchangeInfo,
  type KlineRest,
  type Ticker24h,
} from './schemas';

export class RestError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'RestError';
    this.status = status;
  }
}

/** HTTP 429 (rate limited) or 418 (IP banned). `retryAfterMs` comes from the Retry-After header. */
export class RateLimitedError extends RestError {
  readonly retryAfterMs: number;

  constructor(status: number, retryAfterMs: number) {
    super(`Binance rate limit (HTTP ${status}); retry after ${Math.round(retryAfterMs / 1000)}s`, status);
    this.name = 'RateLimitedError';
    this.retryAfterMs = retryAfterMs;
  }
}

export interface MarketRestApi {
  getTickers24h(symbols: readonly string[]): Promise<Ticker24h[]>;
  getDepth(symbol: string, limit: number): Promise<DepthSnapshot>;
  getAggTrades(symbol: string, limit: number): Promise<AggTradeRest[]>;
  getKlines(symbol: string, interval: string, limit: number): Promise<KlineRest[]>;
  getExchangeInfo(symbols: readonly string[]): Promise<ExchangeInfo>;
}

interface RestClientOptions {
  hosts?: readonly string[];
  http?: AxiosInstance;
  now?: () => number;
}

/**
 * Axios client for Binance public market-data endpoints.
 *
 * - Hosts are tried in order on network errors, timeouts and 5xx responses.
 * - 4xx responses are not retried on another host (the request itself is wrong).
 * - 429/418 put the whole client into a cool-down for the Retry-After period, because the
 *   limit is per IP; requests during the cool-down fail fast with RateLimitedError.
 * - Every response is validated; malformed payloads raise RestError instead of reaching state.
 */
export class BinanceRestClient implements MarketRestApi {
  private readonly hosts: readonly string[];
  private readonly http: AxiosInstance;
  private readonly now: () => number;
  private coolDownUntil = 0;

  constructor({ hosts = REST_HOSTS, http = axios.create({ timeout: 10_000 }), now = Date.now }: RestClientOptions = {}) {
    this.hosts = hosts;
    this.http = http;
    this.now = now;
  }

  getTickers24h(symbols: readonly string[]) {
    return this.get('/api/v3/ticker/24hr', { symbols: JSON.stringify(symbols) }, Ticker24hListSchema);
  }

  getDepth(symbol: string, limit: number) {
    return this.get('/api/v3/depth', { symbol, limit }, DepthSnapshotSchema);
  }

  getAggTrades(symbol: string, limit: number) {
    return this.get('/api/v3/aggTrades', { symbol, limit }, AggTradeListSchema);
  }

  getKlines(symbol: string, interval: string, limit: number) {
    return this.get('/api/v3/klines', { symbol, interval, limit }, KlineListSchema);
  }

  getExchangeInfo(symbols: readonly string[]) {
    return this.get('/api/v3/exchangeInfo', { symbols: JSON.stringify(symbols) }, ExchangeInfoSchema);
  }

  private async get<S extends z.ZodType>(
    path: string,
    params: Record<string, string | number>,
    schema: S,
  ): Promise<z.infer<S>> {
    const remaining = this.coolDownUntil - this.now();
    if (remaining > 0) throw new RateLimitedError(429, remaining);

    let lastError: unknown = null;
    for (const host of this.hosts) {
      try {
        const response = await this.http.get<unknown>(`${host}${path}`, { params });
        const parsed = schema.safeParse(response.data);
        if (!parsed.success) throw new RestError(`Unexpected response from ${path}`);
        return parsed.data;
      } catch (error) {
        if (error instanceof RestError) throw error;
        const status = isAxiosError(error) ? (error.response?.status ?? null) : null;
        if (status === 429 || status === 418) {
          const header = isAxiosError(error) ? Number(error.response?.headers['retry-after']) : NaN;
          const retryAfterMs = (Number.isFinite(header) && header > 0 ? header : 60) * 1000;
          this.coolDownUntil = this.now() + retryAfterMs;
          throw new RateLimitedError(status, retryAfterMs);
        }
        if (status !== null && status >= 400 && status < 500) {
          throw new RestError(`Request to ${path} failed with HTTP ${status}`, status);
        }
        lastError = error; // network error, timeout or 5xx: try the next host
      }
    }
    const message = lastError instanceof Error ? lastError.message : 'unknown error';
    throw new RestError(`Request to ${path} failed on all hosts: ${message}`);
  }
}
