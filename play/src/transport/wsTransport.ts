import type { ClientMessage, ServerMessage } from '@cube4/shared';
import { resolveWsPath } from '../utils/urlResolver';
import type { IGameTransport, TransportStatus } from './types';

export const CUSTOM_WS_URL_KEY = 'cube4.customWsUrl';

export function getDefaultWsUrl(): string {
  const envUrl = import.meta.env.VITE_DEFAULT_WS_URL as string | undefined;
  if (envUrl && envUrl.trim()) return envUrl.trim();
  const wsPath = resolveWsPath(
    {
      wsPath: import.meta.env.VITE_WS_PATH as string | undefined,
      apiBaseUrl: import.meta.env.VITE_API_BASE_URL as string | undefined,
    },
    typeof window !== 'undefined' ? window.location.pathname : undefined,
  );
  if (typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}${wsPath}`;
  }
  return `ws://localhost:8080${wsPath}`;
}

export function getActiveWsUrl(): string {
  try {
    const custom = localStorage.getItem(CUSTOM_WS_URL_KEY);
    if (custom && (custom.startsWith('ws://') || custom.startsWith('wss://'))) {
      return custom;
    }
  } catch {
    // ignore
  }
  return getDefaultWsUrl();
}

export class WebSocketTransport implements IGameTransport {
  readonly mode = 'online' as const;
  private ws: WebSocket | null = null;
  private messageListeners = new Set<(msg: ServerMessage) => void>();
  private statusListeners = new Set<(status: TransportStatus, reason?: string) => void>();
  private closedByUser = false;

  constructor(private readonly url: string) {}

  connect(): void {
    this.closedByUser = false;
    this.emitStatus('connecting');
    try {
      const ws = new WebSocket(this.url);
      this.ws = ws;

      ws.onopen = () => {
        this.emitStatus('connected');
      };

      ws.onmessage = (ev) => {
        try {
          const parsed = JSON.parse(String(ev.data)) as ServerMessage;
          for (const fn of this.messageListeners) fn(parsed);
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (!this.closedByUser) {
          this.emitStatus('disconnected', 'connect_failed');
        }
      };

      ws.onclose = () => {
        this.ws = null;
        this.emitStatus('disconnected', this.closedByUser ? 'user_closed' : 'closed');
      };
    } catch {
      this.emitStatus('disconnected', 'connect_failed');
    }
  }

  send(message: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(message));
    }
  }

  subscribe(onMessage: (msg: ServerMessage) => void): () => void {
    this.messageListeners.add(onMessage);
    return () => this.messageListeners.delete(onMessage);
  }

  onStatusChange(fn: (status: TransportStatus, reason?: string) => void): () => void {
    this.statusListeners.add(fn);
    return () => this.statusListeners.delete(fn);
  }

  disconnect(): void {
    this.closedByUser = true;
    if (this.ws) {
      try {
        this.ws.close(1000, 'Client disconnected');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  private emitStatus(status: TransportStatus, reason?: string): void {
    for (const fn of this.statusListeners) fn(status, reason);
  }
}
