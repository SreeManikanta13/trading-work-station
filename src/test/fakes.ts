/* Test doubles for the market data layer. */
import type { MarketRestApi } from '../market/binance/restClient';
import type { ConnectionEvent, MarketStreamApi, StreamHandler } from '../market/binance/streamClient';

type Listener = (event: unknown) => void;

/** Minimal WebSocket stand-in that reconnecting-websocket accepts; tests drive it explicitly. */
export class FakeWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  static instances: FakeWebSocket[] = [];

  readonly CONNECTING = 0;
  readonly OPEN = 1;
  readonly CLOSING = 2;
  readonly CLOSED = 3;
  readonly url: string;
  readyState = 0;
  binaryType = 'blob';
  sent: string[] = [];
  private readonly listeners = new Map<string, Set<Listener>>();

  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
  }

  static latest(): FakeWebSocket {
    const ws = FakeWebSocket.instances[FakeWebSocket.instances.length - 1];
    if (!ws) throw new Error('No WebSocket created');
    return ws;
  }

  /** Streams in the combined-stream URL. */
  get streams(): string[] {
    const value = new URL(this.url).searchParams.get('streams') ?? '';
    return value ? value.split('/') : [];
  }

  get sentMessages(): { method: string; params: string[]; id: number }[] {
    return this.sent.map((s) => JSON.parse(s) as { method: string; params: string[]; id: number });
  }

  addEventListener(type: string, listener: Listener): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: Listener): void {
    this.listeners.get(type)?.delete(listener);
  }

  send(data: string): void {
    this.sent.push(data);
  }

  close(code = 1000, reason = ''): void {
    if (this.readyState === this.CLOSED) return;
    this.readyState = this.CLOSED;
    this.dispatch('close', { code, reason, wasClean: true });
  }

  // --- test controls
  open(): void {
    this.readyState = this.OPEN;
    this.dispatch('open', {});
  }

  receive(message: unknown): void {
    this.dispatch('message', { data: typeof message === 'string' ? message : JSON.stringify(message) });
  }

  /** Simulates a dropped connection (or a failed connection attempt). */
  drop(): void {
    this.readyState = this.CLOSED;
    this.dispatch('error', {});
    this.dispatch('close', { code: 1006, reason: '', wasClean: false });
  }

  private dispatch(type: string, event: object): void {
    this.listeners.get(type)?.forEach((listener) => {
      listener({ type, target: this, ...event });
    });
  }
}

/** In-memory stream: records subscriptions and lets tests push messages and connection events. */
export class FakeStream implements MarketStreamApi {
  readonly handlers = new Map<string, Set<StreamHandler>>();
  readonly subscribeCalls: string[] = [];
  private readonly listeners = new Set<(event: ConnectionEvent) => void>();

  subscribe(stream: string, handler: StreamHandler): () => void {
    this.subscribeCalls.push(stream);
    let set = this.handlers.get(stream);
    if (!set) {
      set = new Set();
      this.handlers.set(stream, set);
    }
    set.add(handler);
    return () => {
      set.delete(handler);
      if (set.size === 0) this.handlers.delete(stream);
    };
  }

  onConnectionEvent(listener: (event: ConnectionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  get activeStreams(): string[] {
    return [...this.handlers.keys()];
  }

  push(stream: string, data: unknown): void {
    this.handlers.get(stream)?.forEach((handler) => {
      handler(data);
    });
  }

  emit(event: ConnectionEvent): void {
    this.listeners.forEach((listener) => {
      listener(event);
    });
  }
}

export interface Deferred<T> {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (error: unknown) => void;
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** REST API whose methods are vi.fn()s; by default every call stays pending. */
export function fakeRest() {
  return {
    getTickers24h: vi.fn<MarketRestApi['getTickers24h']>(() => new Promise(() => undefined)),
    getDepth: vi.fn<MarketRestApi['getDepth']>(() => new Promise(() => undefined)),
    getAggTrades: vi.fn<MarketRestApi['getAggTrades']>(() => new Promise(() => undefined)),
    getKlines: vi.fn<MarketRestApi['getKlines']>(() => new Promise(() => undefined)),
    getExchangeInfo: vi.fn<MarketRestApi['getExchangeInfo']>(() => new Promise(() => undefined)),
  } satisfies MarketRestApi;
}
