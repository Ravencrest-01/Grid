import type { TelemetryMessage } from '@/types/api';

type WsCallback = (msg: TelemetryMessage) => void;
type StatusCallback = (status: 'connecting' | 'connected' | 'disconnected') => void;

export class WsClient {
  private ws: WebSocket | null = null;
  private url: string;
  private onMessage: WsCallback;
  private onStatus: StatusCallback;
  
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private backoffMs = 1000;
  private readonly maxBackoffMs = 30000;
  private intentionallyClosed = false;

  /**
   * Substations we want frames for. Held here rather than in the caller so a
   * reconnect can restore the feed on its own — the hub forgets subscriptions
   * when the socket drops, so without this a reconnect reads as "connected"
   * while silently delivering nothing.
   */
  private subscriptions = new Set<number>();

  constructor(url: string, onMessage: WsCallback, onStatus: StatusCallback) {
    this.url = url;
    this.onMessage = onMessage;
    this.onStatus = onStatus;
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.CONNECTING || this.ws.readyState === WebSocket.OPEN)) {
      return;
    }

    this.intentionallyClosed = false;
    this.onStatus('connecting');

    this.ws = new WebSocket(this.url);

    this.ws.onopen = () => {
      this.onStatus('connected');
      this.backoffMs = 1000; // reset backoff
      if (this.reconnectTimer) {
        clearTimeout(this.reconnectTimer);
        this.reconnectTimer = null;
      }
      // Replay subscriptions — on a fresh connect this is the initial
      // handshake, on a reconnect it is what actually restores the feed.
      this.flushSubscriptions();
    };

    this.ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data) as TelemetryMessage;
        this.onMessage(msg);
      } catch (err) {
        console.error('Failed to parse WS message', err);
      }
    };

    this.ws.onclose = () => {
      if (this.intentionallyClosed) {
        this.onStatus('disconnected');
        return;
      }
      
      this.onStatus('connecting'); // trying to reconnect
      this.scheduleReconnect();
    };

    this.ws.onerror = (err) => {
      console.error('WS error:', err);
      // onclose will handle reconnect
    };
  }

  /** Ask the hub for these substations' frames. Safe to call before connect. */
  subscribe(substationIds: number[]) {
    for (const id of substationIds) this.subscriptions.add(id);
    this.flushSubscriptions();
  }

  unsubscribe(substationIds: number[]) {
    for (const id of substationIds) this.subscriptions.delete(id);
    if (substationIds.length && this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(
        JSON.stringify({ action: 'unsubscribe', substation_ids: substationIds }),
      );
    }
  }

  private flushSubscriptions() {
    if (this.ws?.readyState !== WebSocket.OPEN || this.subscriptions.size === 0) return;
    this.ws.send(
      JSON.stringify({ action: 'subscribe', substation_ids: [...this.subscriptions] }),
    );
  }

  disconnect() {
    this.intentionallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.onStatus('disconnected');
  }

  private scheduleReconnect() {
    if (this.reconnectTimer) return;
    
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.backoffMs = Math.min(this.backoffMs * 1.5, this.maxBackoffMs);
      this.connect();
    }, this.backoffMs);
  }
}
