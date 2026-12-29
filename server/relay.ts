import { mergeLinearLogs } from '../src/log.js';
import type { BoardOperation, BoardSyncMessage } from '../src/types.js';

interface RoomState {
  ops: BoardOperation[];
  clients: Set<Bun.ServerWebSocket<{ room: string }>>;
}

const rooms = new Map<string, RoomState>();
const port = Number(process.env.PORT ?? 4180);

function getRoom(roomId: string): RoomState {
  let state = rooms.get(roomId);
  if (!state) {
    state = { ops: [], clients: new Set() };
    rooms.set(roomId, state);
  }
  return state;
}

const server = Bun.serve<{ room: string }>({
  port,
  fetch(req, srv) {
    const url = new URL(req.url);
    const match = /^\/rooms\/([a-zA-Z0-9_-]{1,64})$/.exec(url.pathname);
    if (match) {
      const room = match[1]!;
      if (srv.upgrade(req, { data: { room } })) return undefined;
      return new Response('WebSocket upgrade failed', { status: 400 });
    }
    if (url.pathname === '/healthz') {
      return new Response('ok\n');
    }
    return new Response('blackboard relay: connect via ws://host/rooms/<room-id>\n', { status: 200 });
  },
  websocket: {
    open(ws) {
      const state = getRoom(ws.data.room);
      state.clients.add(ws);
      if (state.ops.length > 0) {
        const snap: BoardSyncMessage = {
          kind: 'sync-snapshot',
          room: ws.data.room,
          authorId: 'relay',
          ops: state.ops,
        };
        ws.send(JSON.stringify(snap));
      }
    },
    message(ws, raw) {
      const state = getRoom(ws.data.room);
      const text = typeof raw === 'string' ? raw : new TextDecoder().decode(raw);
      try {
        const msg = JSON.parse(text) as BoardSyncMessage;
        if (msg.kind === 'op') {
          state.ops = mergeLinearLogs(state.ops, [msg.op]);
        } else if (msg.kind === 'sync-snapshot') {
          state.ops = mergeLinearLogs(state.ops, msg.ops);
        }
      } catch {
        return;
      }
      for (const peer of state.clients) {
        if (peer !== ws) peer.send(text);
      }
    },
    close(ws) {
      const state = rooms.get(ws.data.room);
      if (!state) return;
      state.clients.delete(ws);
      if (state.clients.size === 0 && state.ops.length === 0) {
        rooms.delete(ws.data.room);
      }
    },
  },
});

console.log(`blackboard WebSocket relay listening at ws://localhost:${server.port}/rooms/<room-id>`);
