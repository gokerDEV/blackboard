/** Drawing tool identifiers supported by `<black-board>` and the linear log. */
export type BoardTool =
  | 'pen'
  | 'highlighter'
  | 'arrow'
  | 'rect'
  | 'ellipse'
  | 'text'
  | 'eraser'
  | 'laser';

/** Built-in visual skins for `<black-board>`. */
export type BoardSkin = 'classic-2013' | 'modern' | 'minimal';

/** Compact 2D point tuple `[x, y]` or `[x, y, pressure]` in normalized board coordinates (`0..1000` × `0..600`). */
export type BoardPoint = readonly [number, number] | readonly [number, number, number];

/** Base metadata shared by every immutable operation in the linear board log. */
export interface BaseBoardOp {
  /** Globally unique operation identifier. */
  id: string;
  /** Monotonic Lamport-style sequence number for deterministic linear ordering. */
  seq: number;
  /** Epoch millisecond timestamp when the operation was created. */
  ts: number;
  /** Unique participant identifier. */
  authorId: string;
  /** Participant display name. */
  authorName: string;
  /** Participant accent color for cursor & badge identification. */
  authorColor: string;
}

/** Freehand path operation (`pen`, `highlighter`, or `eraser`). */
export interface StrokeBoardOp extends BaseBoardOp {
  /** Discriminant for freehand strokes. */
  type: 'stroke';
  /** Freehand tool type. */
  tool: 'pen' | 'highlighter' | 'eraser';
  /** Stroke ink color (CSS hex/rgba). */
  color: string;
  /** Base stroke width in logical board units. */
  size: number;
  /** Opacity in `[0, 1]`. */
  opacity: number;
  /** Ordered path vertices in logical board coordinates. */
  points: BoardPoint[];
}

/** Geometric vector shape operation (`arrow`, `rect`, or `ellipse`). */
export interface ShapeBoardOp extends BaseBoardOp {
  /** Discriminant for geometric shapes. */
  type: 'shape';
  /** Shape kind. */
  shape: 'arrow' | 'rect' | 'ellipse';
  /** Stroke color. */
  color: string;
  /** Line width in logical board units. */
  size: number;
  /** Starting X coordinate. */
  x1: number;
  /** Starting Y coordinate. */
  y1: number;
  /** Ending X coordinate. */
  x2: number;
  /** Ending Y coordinate. */
  y2: number;
}

/** Chalk / whiteboard text note operation. */
export interface TextBoardOp extends BaseBoardOp {
  /** Discriminant for text annotations. */
  type: 'text';
  /** Horizontal position in logical board coordinates. */
  x: number;
  /** Vertical baseline position in logical board coordinates. */
  y: number;
  /** Text string content. */
  text: string;
  /** Text fill color. */
  color: string;
  /** Font size in logical board units. */
  fontSize: number;
  /** Optional font family name (`'Caveat'`, `'Outfit'`, `'Paper Mono'`, `'Georgia'`). */
  fontFamily?: string;
}

/** Non-destructive per-author undo operation referencing an earlier `targetOpId`. */
export interface UndoBoardOp extends BaseBoardOp {
  /** Discriminant for undo tombstone. */
  type: 'undo';
  /** Operation ID being undone. */
  targetOpId: string;
}

/** Non-destructive per-author redo operation restoring an earlier `targetOpId`. */
export interface RedoBoardOp extends BaseBoardOp {
  /** Discriminant for redo restoration. */
  type: 'redo';
  /** Operation ID being restored. */
  targetOpId: string;
}

/** Linear board clear checkpoint (replayable and undoable). */
export interface ClearBoardOp extends BaseBoardOp {
  /** Discriminant for clear checkpoint. */
  type: 'clear';
}

/** Union of all linear operations stored in a blackboard session log. */
export type BoardOperation =
  | StrokeBoardOp
  | ShapeBoardOp
  | TextBoardOp
  | UndoBoardOp
  | RedoBoardOp
  | ClearBoardOp;

/** Drawable operations materialized after resolving undo/redo and clear checkpoints. */
export type DrawableBoardOp = StrokeBoardOp | ShapeBoardOp | TextBoardOp;

/** Ephemeral live remote cursor & presence state for a connected peer. */
export interface PeerCursor {
  /** Remote participant ID. */
  authorId: string;
  /** Remote participant display name. */
  authorName: string;
  /** Remote participant accent color. */
  authorColor: string;
  /** Logical X position on the board. */
  x: number;
  /** Logical Y position on the board. */
  y: number;
  /** Active tool currently selected by the peer. */
  tool: BoardTool;
  /** Timestamp of the latest cursor heartbeat. */
  updatedAt: number;
}

/** Ephemeral in-progress stroke broadcast before pointer release for zero-latency remote drawing. */
export interface LiveStrokePacket {
  /** Temporary stroke ID matching the eventual committed operation ID. */
  id: string;
  /** Participant ID. */
  authorId: string;
  /** Participant display name. */
  authorName: string;
  /** Participant accent color. */
  authorColor: string;
  /** Tool being drawn. */
  tool: 'pen' | 'highlighter' | 'eraser' | 'laser';
  /** Stroke ink color. */
  color: string;
  /** Stroke width. */
  size: number;
  /** Opacity in `[0, 1]`. */
  opacity: number;
  /** Current accumulated points. */
  points: BoardPoint[];
}

/** Wire protocol message exchanged over any {@link BoardSyncAdapter}. */
export type BoardSyncMessage =
  | { kind: 'op'; room: string; op: BoardOperation }
  | { kind: 'live'; room: string; stroke: LiveStrokePacket | null; authorId: string }
  | { kind: 'cursor'; room: string; cursor: PeerCursor }
  | { kind: 'sync-request'; room: string; authorId: string }
  | { kind: 'sync-snapshot'; room: string; authorId: string; ops: BoardOperation[] };

/** Pluggable transport interface for real-time collaborative board synchronization. */
export interface BoardSyncAdapter {
  /** Sends a protocol message to all other participants in the room. */
  send(message: BoardSyncMessage): void;
  /** Subscribes to incoming protocol messages and returns an unsubscribe function. */
  subscribe(listener: (message: BoardSyncMessage) => void): () => void;
  /** Closes the underlying transport cleanly. */
  close(): void;
}
