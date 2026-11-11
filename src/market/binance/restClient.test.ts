import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { BinanceRestClient, RateLimitedError, RestError } from './restClient';

type Responder = (config: InternalAxiosRequestConfig) => { status: number; data?: unknown; headers?: Record<string, string> } | 'network-error';

function clientWith(responder: Responder, now = () => 0) {
  const calls: string[] = [];
  const adapter: AxiosAdapter = (config) => {
    calls.push(config.url ?? '');
    const result = responder(config);
    if (result === 'network-error') return Promise.reject(new AxiosError('Network Error', 'ERR_NETWORK', config));
    const response = { data: result.data, status: result.status, statusText: '', headers: result.headers ?? {}, config };
    if (result.status >= 400) {
      return Promise.reject(new AxiosError(`HTTP ${result.status}`, 'ERR_BAD_RESPONSE', config, null, response));
    }
    return Promise.resolve(response);
  };
  const client = new BinanceRestClient({ hosts: ['https://a.test', 'https://b.test'], http: axios.create({ adapter }), now });
  return { client, calls };
}

const depth = { lastUpdateId: 1, bids: [['1.0', '2.0']], asks: [['1.1', '3.0']] };

describe('BinanceRestClient', () => {
  it('requests the market-data endpoints with the expected parameters', async () => {
    const seen: unknown[] = [];
    const { client } = clientWith((config) => {
      seen.push([config.url, config.params]);
      return { status: 200, data: depth };
    });
    await client.getDepth('BTCUSDT', 1000);
    expect(seen).toEqual([['https://a.test/api/v3/depth', { symbol: 'BTCUSDT', limit: 1000 }]]);
  });

  it('falls back to the next host on network errors and 5xx', async () => {
    const { client, calls } = clientWith((config) =>
      config.url?.startsWith('https://a.test') ? 'network-error' : { status: 200, data: depth },
    );
    await expect(client.getDepth('BTCUSDT', 10)).resolves.toEqual(depth);
    expect(calls).toEqual(['https://a.test/api/v3/depth', 'https://b.test/api/v3/depth']);
  });

  it('does not retry other hosts on a 4xx error', async () => {
    const { client, calls } = clientWith(() => ({ status: 400, data: { code: -1121, msg: 'Invalid symbol.' } }));
    await expect(client.getDepth('NOPE', 10)).rejects.toBeInstanceOf(RestError);
    expect(calls).toHaveLength(1);
  });

  it('honours Retry-After on 429 and fails fast during the cool-down', async () => {
    let time = 0;
    const { client, calls } = clientWith(() => ({ status: 429, headers: { 'retry-after': '30' } }), () => time);
    const error = await client.getDepth('BTCUSDT', 10).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RateLimitedError);
    expect((error as RateLimitedError).retryAfterMs).toBe(30_000);

    time = 10_000;
    await expect(client.getKlines('BTCUSDT', '1m', 10)).rejects.toBeInstanceOf(RateLimitedError);
    expect(calls).toHaveLength(1); // no request sent during the cool-down
  });

  it('rejects malformed responses instead of returning them', async () => {
    const { client } = clientWith(() => ({ status: 200, data: { lastUpdateId: 'oops' } }));
    await expect(client.getDepth('BTCUSDT', 10)).rejects.toThrow('Unexpected response');
  });

  it('sends the symbols list as a JSON array', async () => {
    let params: unknown;
    const { client } = clientWith((config) => {
      params = config.params;
      return { status: 200, data: [] };
    });
    await client.getTickers24h(['BTCUSDT', 'ETHUSDT']);
    expect(params).toEqual({ symbols: '["BTCUSDT","ETHUSDT"]' });
  });
});
