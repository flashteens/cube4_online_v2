import type { ClientMessage, ServerMessage } from '@cube4/shared';

export type TransportMode = 'online' | 'offline';
export type TransportStatus = 'disconnected' | 'connecting' | 'connected';

export interface IGameTransport {
  readonly mode: TransportMode;
  send(message: ClientMessage): void;
  subscribe(onMessage: (msg: ServerMessage) => void): () => void;
  onStatusChange(fn: (status: TransportStatus, reason?: string) => void): () => void;
  disconnect(): void;
  /** Offline mode only: freezes/resumes turn timer and all pending AI timers cleanly. */
  setPaused?(paused: boolean): void;
}
