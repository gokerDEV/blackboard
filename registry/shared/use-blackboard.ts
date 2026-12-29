import * as React from 'react';
import {
  BOARD_LOGICAL_HEIGHT,
  BOARD_LOGICAL_WIDTH,
  BroadcastChannelSyncAdapter,
  WebSocketSyncAdapter,
  createOpId,
  createRedoOp,
  createUndoOp,
  exportLogToSvg,
  materializeLinearLog,
  mergeLinearLogs,
  nextSequence,
  serializeLinearLog,
  simplifyPoints,
  type BoardOperation,
  type BoardPoint,
  type BoardSyncAdapter,
  type BoardSyncMessage,
  type BoardTool,
  type PeerCursor,
} from '@goker/blackboard';

export interface UseBlackBoardOptions {
  room: string;
  user?: string;
  authorId?: string;
  authorColor?: string;
  wsUrl?: string;
  adapter?: BoardSyncAdapter;
}

export function useBlackBoard(options: UseBlackBoardOptions) {
  const authorId = React.useMemo(
    () => options.authorId ?? `peer-${Math.random().toString(36).slice(2, 8)}`,
    [options.authorId]
  );
  const authorName = options.user ?? 'Guest';
  const authorColor = options.authorColor ?? '#38bdf8';

  const [ops, setOps] = React.useState<BoardOperation[]>([]);
  const [replayCount, setReplayCount] = React.useState<number | null>(null);
  const [tool, setTool] = React.useState<BoardTool>('pen');
  const [color, setColor] = React.useState('#f4f4f5');
  const [size, setSize] = React.useState(4);
  const [cursors, setCursors] = React.useState<Record<string, PeerCursor>>({});
  const adapterRef = React.useRef<BoardSyncAdapter | null>(null);
  const opsRef = React.useRef<BoardOperation[]>([]);
  opsRef.current = ops;

  React.useEffect(() => {
    const adapter =
      options.adapter ??
      (options.wsUrl
        ? new WebSocketSyncAdapter(options.wsUrl)
        : new BroadcastChannelSyncAdapter(options.room));
    const owned = !options.adapter;
    adapterRef.current = adapter;

    const unsub = adapter.subscribe((msg: BoardSyncMessage) => {
      if (msg.room !== options.room) return;
      if (msg.kind === 'op' && msg.op.authorId !== authorId) {
        setOps((prev) => mergeLinearLogs(prev, [msg.op]));
      } else if (msg.kind === 'cursor' && msg.cursor.authorId !== authorId) {
        setCursors((prev) => ({ ...prev, [msg.cursor.authorId]: msg.cursor }));
      } else if (msg.kind === 'sync-request' && msg.authorId !== authorId && opsRef.current.length > 0) {
        adapter.send({
          kind: 'sync-snapshot',
          room: options.room,
          authorId,
          ops: opsRef.current,
        });
      } else if (msg.kind === 'sync-snapshot' && msg.authorId !== authorId) {
        setOps((prev) => mergeLinearLogs(prev, msg.ops));
      }
    });

    adapter.send({ kind: 'sync-request', room: options.room, authorId });
    return () => {
      unsub();
      if (owned) adapter.close();
      adapterRef.current = null;
    };
  }, [options.room, options.wsUrl, options.adapter, authorId]);

  const commit = React.useCallback(
    (op: BoardOperation) => {
      setOps((prev) => mergeLinearLogs(prev, [op]));
      setReplayCount(null);
      adapterRef.current?.send({ kind: 'op', room: options.room, op });
    },
    [options.room]
  );

  const commitStroke = React.useCallback(
    (points: BoardPoint[], strokeTool: 'pen' | 'highlighter' | 'eraser' = 'pen') => {
      const simplified = simplifyPoints(points);
      if (simplified.length === 0) return;
      commit({
        id: createOpId(authorId),
        seq: nextSequence(opsRef.current),
        ts: Date.now(),
        authorId,
        authorName,
        authorColor,
        type: 'stroke',
        tool: strokeTool,
        color,
        size: strokeTool === 'highlighter' ? size * 3 : strokeTool === 'eraser' ? size * 3.5 : size,
        opacity: strokeTool === 'highlighter' ? 0.34 : 1,
        points: simplified,
      });
    },
    [authorId, authorName, authorColor, color, size, commit]
  );

  const undo = React.useCallback(() => {
    const op = createUndoOp(opsRef.current, { authorId, authorName, authorColor });
    if (op) commit(op);
  }, [authorId, authorName, authorColor, commit]);

  const redo = React.useCallback(() => {
    const op = createRedoOp(opsRef.current, { authorId, authorName, authorColor });
    if (op) commit(op);
  }, [authorId, authorName, authorColor, commit]);

  const clear = React.useCallback(() => {
    commit({
      id: createOpId(authorId),
      seq: nextSequence(opsRef.current),
      ts: Date.now(),
      authorId,
      authorName,
      authorColor,
      type: 'clear',
    });
  }, [authorId, authorName, authorColor, commit]);

  const drawables = React.useMemo(
    () => materializeLinearLog(ops, replayCount ?? ops.length),
    [ops, replayCount]
  );

  return {
    logicalWidth: BOARD_LOGICAL_WIDTH,
    logicalHeight: BOARD_LOGICAL_HEIGHT,
    ops,
    drawables,
    replayCount,
    setReplayCount,
    tool,
    setTool,
    color,
    setColor,
    size,
    setSize,
    cursors: Object.values(cursors),
    commitStroke,
    undo,
    redo,
    clear,
    exportJson: () => serializeLinearLog(ops),
    exportSvg: (bg = '#141b18') => exportLogToSvg(ops, bg, replayCount ?? ops.length),
  };
}
