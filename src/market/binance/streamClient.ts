import ReconnectingWebSocket from 'reconnecting-websocket';
import type { ConnectionState } from '../types';
import { STREAM_HOSTS } from './config';
import { ControlErrorSchema, ControlSuccessSchema, StreamEnvelopeSchema } from './schemas';

export type StreamHandler = (data: unknown) => void;
/** `open`: first connection; `reopen`: connected again after a drop; `lost`: connection dropped. */
export type ConnectionEvent = 'open' | 'reopen' | 'lost';

export interface MarketStreamApi {
  /** Adds a handler for a stream. The stream is subscribed once, however many handlers it has. */
  subscribe(stream: string, handler: StreamHandler): () => void;
  onConnectionEvent(listener: (event: ConnectionEvent) => void): () => void;
}

/** Binance: max 1024 streams per connection. */
const MAX_STREAMS = 1024;
/** Streams per SUBSCRIBE/UNSUBSCRIBE message. */
const STREAMS_PER_MESSAGE = 100;

interface StreamClientOptions {
  hosts?: readonly string[];
  /** WebSocket constructor (injected in tests). */
  WebSocket?: unknown;
  /** Random extra delay (0–n ms) before each reconnect attempt, so clients don't reconnect in lockstep. */
  reconnectJitterMs?: number;
  /** Minimum gap between control messages. Binance allows 5 incoming messages/s per connection. */
  sendIntervalMs?: number;
  /** Consecutive failed connection attempts before switching to the next host. */
  failuresBeforeHostSwitch?: number;
  /** Reconnect if nothing is received for this long while connected. */
  silenceTimeoutMs?: number;
  onStatus?: (state: ConnectionState) => void;
  random?: () => number;
}

/**
 * One combined-stream WebSocket connection (`/stream?streams=…`) shared by all feeds.
 *
 * - Streams are reference counted by handler; the desired set is reconciled with what is
 *   subscribed on the server, batching changes into single SUBSCRIBE/UNSUBSCRIBE messages that are
 *   sent no faster than `sendIntervalMs`.
 * - Each (re)connect URL contains the full desired set, so after a reconnect everything is
 *   resubscribed without extra messages.
 * - Reconnects use exponential backoff (1s → 30s) plus jitter; after repeated failures the next
 *   host is tried. The connection is closed when no streams are needed.
 * - Malformed messages are counted and dropped; a throwing handler never affects other handlers.
 */
export class BinanceStreamClient implements MarketStreamApi {
  private readonly hosts: readonly string[];
  private readonly options: Required<Omit<StreamClientOptions, 'hosts' | 'WebSocket' | 'onStatus'>> & {
    WebSocket: unknown;
    onStatus: ((state: ConnectionState) => void) | undefined;
  };

  private readonly handlers = new Map<string, Set<StreamHandler>>();
  private readonly connectionListeners = new Set<(event: ConnectionEvent) => void>();
  private socket: ReconnectingWebSocket | null = null;
  private isOpen = false;
  private hasBeenOpen = false;
  /** Streams subscribed on the current connection (URL + SUBSCRIBEs − UNSUBSCRIBEs). */
  private serverStreams = new Set<string>();
  /** Streams in the URL of the connection attempt in progress. */
  private connectingStreams = new Set<string>();
  private hostIndex = 0;
  private failedAttempts = 0;
  private attemptCount = 0;
  private hasAttempted = false;
  private attemptOpened = false;
  private reconcileScheduled = false;
  private sendQueue: string[] = [];
  private sendTimer: ReturnType<typeof setTimeout> | null = null;
  private silenceTimer: ReturnType<typeof setInterval> | null = null;
  private lastMessageAt = 0;
  private nextRequestId = 1;

  /** Messages that could not be parsed or recognised. */
  malformedMessages = 0;

  constructor({ hosts = STREAM_HOSTS, WebSocket, onStatus, ...rest }: StreamClientOptions = {}) {
    this.hosts = hosts;
    this.options = {
      reconnectJitterMs: rest.reconnectJitterMs ?? 1000,
      sendIntervalMs: rest.sendIntervalMs ?? 250,
      failuresBeforeHostSwitch: rest.failuresBeforeHostSwitch ?? 2,
      silenceTimeoutMs: rest.silenceTimeoutMs ?? 60_000,
      random: rest.random ?? Math.random,
      WebSocket,
      onStatus,
    };
  }

  subscribe(stream: string, handler: StreamHandler): () => void {
    let set = this.handlers.get(stream);
    if (!set) {
      set = new Set();
      this.handlers.set(stream, set);
    }
    set.add(handler);
    this.scheduleReconcile();
    return () => {
      const current = this.handlers.get(stream);
      if (!current?.delete(handler)) return;
      if (current.size === 0) this.handlers.delete(stream);
      this.scheduleReconcile();
    };
  }

  onConnectionEvent(listener: (event: ConnectionEvent) => void): () => void {
    this.connectionListeners.add(listener);
    return () => this.connectionListeners.delete(listener);
  }

  /** Streams currently subscribed on the server connection (for diagnostics and tests). */
  get subscribedStreams(): ReadonlySet<string> {
    return this.serverStreams;
  }

  get currentHost(): string {
    return this.hosts[this.hostIndex] ?? '';
  }

  /** Closes the connection and forgets all handlers. */
  dispose(): void {
    this.handlers.clear();
    this.closeSocket();
  }

  // --------------------------------------------------------------- reconcile

  private scheduleReconcile(): void {
    if (this.reconcileScheduled) return;
    this.reconcileScheduled = true;
    // Coalesce changes made in the same tick (e.g. a cluster switching symbol) into one message pair.
    queueMicrotask(() => {
      this.reconcileScheduled = false;
      this.reconcile();
    });
  }

  private reconcile(): void {
    const desired = [...this.handlers.keys()];
    if (desired.length === 0) {
      this.closeSocket();
      return;
    }
    if (desired.length > MAX_STREAMS) {
      console.error(`Too many streams (${desired.length}); Binance allows ${MAX_STREAMS} per connection.`);
    }
    if (!this.socket) {
      this.openSocket();
      return;
    }
    if (!this.isOpen) return; // the next connection URL will carry the desired set

    const wanted = new Set(desired);
    const toRemove = [...this.serverStreams].filter((s) => !wanted.has(s));
    const toAdd = desired.filter((s) => !this.serverStreams.has(s));
    if (toRemove.length > 0) {
      this.enqueueControl('UNSUBSCRIBE', toRemove);
      toRemove.forEach((s) => this.serverStreams.delete(s));
    }
    if (toAdd.length > 0) {
      this.enqueueControl('SUBSCRIBE', toAdd);
      toAdd.forEach((s) => this.serverStreams.add(s));
    }
    if (toAdd.length > 0 || toRemove.length > 0) this.publishStatus('open');
  }

  // -------------------------------------------------------------- connection

  private openSocket(): void {
    this.attemptCount = 0;
    this.hasAttempted = false;
    const urlProvider = async (): Promise<string> => {
      if (this.hasAttempted && this.options.reconnectJitterMs > 0) {
        const jitter = this.options.random() * this.options.reconnectJitterMs;
        await new Promise((resolve) => setTimeout(resolve, jitter));
      }
      this.attemptCount++;
      this.hasAttempted = true;
      if (this.failedAttempts >= this.options.failuresBeforeHostSwitch && this.hosts.length > 1) {
        this.hostIndex = (this.hostIndex + 1) % this.hosts.length;
        this.failedAttempts = 0;
      }
      const streams = [...this.handlers.keys()].slice(0, MAX_STREAMS);
      this.connectingStreams = new Set(streams);
      this.attemptOpened = false;
      this.publishStatus(this.hasBeenOpen ? 'reconnecting' : 'connecting');
      return `${this.currentHost}/stream?streams=${streams.join('/')}`;
    };

    const socket = new ReconnectingWebSocket(urlProvider, [], {
      WebSocket: this.options.WebSocket,
      minReconnectionDelay: 1000,
      maxReconnectionDelay: 30_000,
      reconnectionDelayGrowFactor: 2,
      connectionTimeout: 10_000,
      // A connection must stay up this long before the backoff resets.
      minUptime: 5000,
      maxRetries: Infinity,
      // Never queue messages while disconnected: the reconnect URL carries the subscriptions.
      maxEnqueuedMessages: 0,
    });
    socket.addEventListener('open', this.handleOpen);
    socket.addEventListener('close', this.handleClose);
    socket.addEventListener('message', this.handleMessage);
    this.socket = socket;
  }

  private closeSocket(): void {
    const socket = this.socket;
    if (!socket) return;
    this.socket = null;
    socket.removeEventListener('open', this.handleOpen);
    socket.removeEventListener('close', this.handleClose);
    socket.removeEventListener('message', this.handleMessage);
    socket.close();
    const wasOpen = this.isOpen;
    this.resetConnectionState();
    this.hasBeenOpen = false;
    this.publishStatus('idle');
    if (wasOpen) this.emit('lost');
  }

  private readonly handleOpen = (): void => {
    this.isOpen = true;
    this.attemptCount = 0;
    this.attemptOpened = true;
    this.failedAttempts = 0;
    this.serverStreams = new Set(this.connectingStreams);
    const event: ConnectionEvent = this.hasBeenOpen ? 'reopen' : 'open';
    this.hasBeenOpen = true;
    this.armSilenceTimer();
    this.publishStatus('open');
    this.emit(event);
    this.reconcile(); // handlers may have changed while connecting
  };

  private readonly handleClose = (): void => {
    const wasOpen = this.isOpen;
    if (!this.attemptOpened) this.failedAttempts++;
    this.resetConnectionState();
    this.publishStatus('reconnecting');
    if (wasOpen) this.emit('lost');
  };

  private resetConnectionState(): void {
    this.isOpen = false;
    this.serverStreams = new Set();
    this.sendQueue = [];
    if (this.sendTimer !== null) clearTimeout(this.sendTimer);
    this.sendTimer = null;
    if (this.silenceTimer !== null) clearInterval(this.silenceTimer);
    this.silenceTimer = null;
  }

  /**
   * Checks periodically whether anything arrived recently. (Re-arming a timer on every message
   * would cost a clearTimeout + setTimeout per message, hundreds per second when busy.)
   */
  private armSilenceTimer(): void {
    this.lastMessageAt = Date.now();
    if (this.silenceTimer !== null) return;
    const checkEvery = Math.max(250, Math.min(5000, this.options.silenceTimeoutMs / 4));
    this.silenceTimer = setInterval(() => {
      if (Date.now() - this.lastMessageAt < this.options.silenceTimeoutMs) return;
      if (this.silenceTimer !== null) clearInterval(this.silenceTimer);
      this.silenceTimer = null;
      this.socket?.reconnect(4000, 'No data received');
    }, checkEvery);
  }

  // ---------------------------------------------------------------- messages

  private readonly handleMessage = (event: MessageEvent): void => {
    this.lastMessageAt = Date.now();
    let json: unknown;
    try {
      json = typeof event.data === 'string' ? JSON.parse(event.data) : undefined;
    } catch {
      json = undefined;
    }

    const envelope = StreamEnvelopeSchema.safeParse(json);
    if (envelope.success) {
      const { stream, data } = envelope.data;
      if (stream === '!serverShutdown') {
        // Documented: the server is about to close the connection; reconnect now.
        this.socket?.reconnect(4001, 'Server shutdown');
        return;
      }
      this.handlers.get(stream)?.forEach((handler) => {
        try {
          handler(data);
        } catch (error) {
          console.error(`Handler for ${stream} failed`, error);
        }
      });
      return;
    }

    const failure = ControlErrorSchema.safeParse(json);
    if (failure.success) {
      const { code, msg, id } = failure.data;
      console.warn(`Binance stream request ${String(id ?? '(no id)')} failed (code ${code}): ${msg}`);
      return;
    }
    if (ControlSuccessSchema.safeParse(json).success) return;
    this.malformedMessages++;
  };

  private enqueueControl(method: 'SUBSCRIBE' | 'UNSUBSCRIBE', streams: string[]): void {
    for (let i = 0; i < streams.length; i += STREAMS_PER_MESSAGE) {
      const params = streams.slice(i, i + STREAMS_PER_MESSAGE);
      this.sendQueue.push(JSON.stringify({ method, params, id: this.nextRequestId++ }));
    }
    this.pumpSendQueue();
  }

  private pumpSendQueue(): void {
    if (this.sendTimer !== null || !this.socket || !this.isOpen) return;
    const message = this.sendQueue.shift();
    if (message === undefined) return;
    this.socket.send(message);
    this.sendTimer = setTimeout(() => {
      this.sendTimer = null;
      this.pumpSendQueue();
    }, this.options.sendIntervalMs);
  }

  // ------------------------------------------------------------------ events

  private emit(event: ConnectionEvent): void {
    this.connectionListeners.forEach((listener) => {
      try {
        listener(event);
      } catch (error) {
        console.error('Connection listener failed', error);
      }
    });
  }

  private publishStatus(status: ConnectionState['status']): void {
    this.options.onStatus?.({
      status,
      host: status === 'idle' ? null : this.currentHost,
      streamCount: this.serverStreams.size,
      attempt: status === 'open' || status === 'idle' ? 0 : this.attemptCount,
    });
  }
}
