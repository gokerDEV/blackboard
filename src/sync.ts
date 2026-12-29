import type { BoardSyncAdapter, BoardSyncMessage } from './types.js';

/**
 * Zero-backend real-time sync adapter powered by the browser `BroadcastChannel`
 * API — instantly synchronizes multiple tabs, windows, or split-screen boards
 * in the same room with zero server infrastructure.
 */
export class BroadcastChannelSyncAdapter implements BoardSyncAdapter {
  #channel: BroadcastChannel | null = null;
  #listeners = new Set<(msg: BoardSyncMessage) => void>();

  /** Opens a `BroadcastChannel` scoped to `room`. */
  constructor(room: string) {
    if (typeof BroadcastChannel !== 'undefined') {
      this.#channel = new BroadcastChannel(`goker-blackboard:${room}`);
      this.#channel.onmessage = (event: MessageEvent<BoardSyncMessage>) => {
        if (!event.data || typeof event.data !== 'object') return;
        for (const fn of this.#listeners) fn(event.data);
      };
    }
  }

  /** Broadcasts a sync message to every other peer in the same room. */
  send(message: BoardSyncMessage): void {
    try {
      this.#channel?.postMessage(message);
    } catch {
      // Ignore closed channel errors
    }
  }

  /** Registers an incoming message handler and returns an unsubscribe callback. */
  subscribe(listener: (message: BoardSyncMessage) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Closes the underlying `BroadcastChannel`. */
  close(): void {
    this.#listeners.clear();
    this.#channel?.close();
    this.#channel = null;
  }
}

/**
 * Production real-time sync adapter over standard `WebSocket` with automatic
 * reconnect and message queueing — connects remote participants across the
 * internet through `server/relay.ts` or any compatible WebSocket room server.
 */
export class WebSocketSyncAdapter implements BoardSyncAdapter {
  #url: string;
  #ws: WebSocket | null = null;
  #listeners = new Set<(msg: BoardSyncMessage) => void>();
  #queue: string[] = [];
  #closed = false;
  #reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  /** Connects to `wsUrl` (e.g. `wss://board.example.com/rooms/standup`). */
  constructor(wsUrl: string) {
    this.#url = wsUrl;
    this.#connect();
  }

  #connect(): void {
    if (this.#closed || typeof WebSocket === 'undefined') return;
    try {
      const ws = new WebSocket(this.#url);
      this.#ws = ws;

      ws.onopen = () => {
        while (this.#queue.length > 0 && ws.readyState === WebSocket.OPEN) {
          ws.send(this.#queue.shift()!);
        }
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as BoardSyncMessage;
          if (!parsed || typeof parsed !== 'object') return;
          for (const fn of this.#listeners) fn(parsed);
        } catch {
          // Ignore non-JSON frames
        }
      };

      ws.onclose = () => {
        if (this.#ws === ws) this.#ws = null;
        if (!this.#closed) {
          this.#reconnectTimer = setTimeout(() => this.#connect(), 1500);
        }
      };
    } catch {
      if (!this.#closed) {
        this.#reconnectTimer = setTimeout(() => this.#connect(), 2000);
      }
    }
  }

  /** Sends a protocol message over WebSocket (queuing if still connecting). */
  send(message: BoardSyncMessage): void {
    const payload = JSON.stringify(message);
    if (this.#ws && this.#ws.readyState === WebSocket.OPEN) {
      this.#ws.send(payload);
    } else if (message.kind === 'op' || message.kind === 'sync-request') {
      if (this.#queue.length < 200) this.#queue.push(payload);
    }
  }

  /** Registers an incoming message listener and returns an unsubscribe callback. */
  subscribe(listener: (message: BoardSyncMessage) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Permanently closes the WebSocket and cancels reconnect timers. */
  close(): void {
    this.#closed = true;
    if (this.#reconnectTimer !== null) {
      clearTimeout(this.#reconnectTimer);
      this.#reconnectTimer = null;
    }
    this.#listeners.clear();
    this.#ws?.close();
    this.#ws = null;
  }
}

/**
 * In-memory multi-peer room hub for deterministic tests and single-page
 * multi-user split-screen collaboration without touching `BroadcastChannel`.
 */
export class InMemoryRoomHub {
  #peers = new Set<(msg: BoardSyncMessage) => void>();

  /** Creates a new peer {@link BoardSyncAdapter} attached to this in-memory room. */
  createPeer(): BoardSyncAdapter {
    const localListeners = new Set<(msg: BoardSyncMessage) => void>();
    const deliver = (msg: BoardSyncMessage) => {
      for (const fn of localListeners) fn(msg);
    };
    this.#peers.add(deliver);

    return {
      send: (message) => {
        for (const peer of this.#peers) {
          if (peer !== deliver) peer(message);
        }
      },
      subscribe: (listener) => {
        localListeners.add(listener);
        return () => {
          localListeners.delete(listener);
        };
      },
      close: () => {
        localListeners.clear();
        this.#peers.delete(deliver);
      },
    };
  }
}
