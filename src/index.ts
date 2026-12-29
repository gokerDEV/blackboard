/**
 * Zero-dependency real-time collaborative whiteboard engine with a deterministic
 * linear append-only operation log, per-author undo/redo, time-travel replay,
 * vector SVG export, and pluggable BroadcastChannel / WebSocket sync adapters —
 * resurrected from a 2013 HTML5 Canvas chalkboard.
 *
 * @example
 * ```ts
 * import {
 *   BroadcastChannelSyncAdapter,
 *   materializeLinearLog,
 *   mergeLinearLogs,
 * } from '@goker/blackboard';
 *
 * const sync = new BroadcastChannelSyncAdapter('design-review');
 * sync.subscribe((msg) => console.log('Remote event:', msg.kind));
 * ```
 *
 * @module
 */

export {
  BOARD_LOGICAL_HEIGHT,
  BOARD_LOGICAL_WIDTH,
  createOpId,
  createRedoOp,
  createUndoOp,
  exportLogToSvg,
  findLastRedoableOpId,
  findLastUndoableOpId,
  materializeLinearLog,
  mergeLinearLogs,
  nextSequence,
  parseLinearLog,
  serializeLinearLog,
  simplifyPoints,
} from './log.js';

export {
  BroadcastChannelSyncAdapter,
  InMemoryRoomHub,
  WebSocketSyncAdapter,
} from './sync.js';

export type {
  BaseBoardOp,
  BoardOperation,
  BoardPoint,
  BoardSkin,
  BoardSyncAdapter,
  BoardSyncMessage,
  BoardTool,
  ClearBoardOp,
  DrawableBoardOp,
  LiveStrokePacket,
  PeerCursor,
  RedoBoardOp,
  ShapeBoardOp,
  StrokeBoardOp,
  TextBoardOp,
  UndoBoardOp,
} from './types.js';
