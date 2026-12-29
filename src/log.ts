import type {
  BoardOperation,
  BoardPoint,
  DrawableBoardOp,
  RedoBoardOp,
  UndoBoardOp,
} from './types.js';

/** Standard logical canvas width used for resolution-independent linear coordinates. */
export const BOARD_LOGICAL_WIDTH = 1000;

/** Standard logical canvas height used for resolution-independent linear coordinates. */
export const BOARD_LOGICAL_HEIGHT = 600;

let idCounter = 0;

/**
 * Generates a collision-resistant operation ID scoped to `authorId`.
 */
export function createOpId(authorId: string): string {
  idCounter += 1;
  const rand = Math.random().toString(36).slice(2, 7);
  return `${authorId}-${Date.now().toString(36)}-${idCounter.toString(36)}-${rand}`;
}

/**
 * Computes the next Lamport sequence number from an existing linear operation log.
 */
export function nextSequence(ops: readonly BoardOperation[]): number {
  let maxSeq = 0;
  for (const op of ops) {
    if (op.seq > maxSeq) maxSeq = op.seq;
  }
  return maxSeq + 1;
}

/**
 * Deterministically merges local and incoming linear operation logs:
 * deduplicates by `id` and sorts canonically by `(seq, ts, authorId, id)` so
 * concurrent remote peers always converge to the exact same linear history.
 */
export function mergeLinearLogs(
  local: readonly BoardOperation[],
  incoming: readonly BoardOperation[]
): BoardOperation[] {
  const map = new Map<string, BoardOperation>();
  for (const op of local) map.set(op.id, op);
  for (const op of incoming) map.set(op.id, op);

  return Array.from(map.values()).sort((a, b) => {
    if (a.seq !== b.seq) return a.seq - b.seq;
    if (a.ts !== b.ts) return a.ts - b.ts;
    if (a.authorId !== b.authorId) return a.authorId.localeCompare(b.authorId);
    return a.id.localeCompare(b.id);
  });
}

/**
 * Simplifies a dense pointer polyline by dropping points closer than `minDist`
 * logical units, keeping linear JSON logs compact without losing smoothness.
 */
export function simplifyPoints(points: readonly BoardPoint[], minDist = 1.6): BoardPoint[] {
  if (points.length <= 2) return [...points];
  const minSq = minDist * minDist;
  const out: BoardPoint[] = [points[0]!];

  for (let i = 1; i < points.length - 1; i++) {
    const prev = out[out.length - 1]!;
    const cur = points[i]!;
    const dx = cur[0] - prev[0];
    const dy = cur[1] - prev[1];
    if (dx * dx + dy * dy >= minSq) {
      out.push(cur);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/**
 * Materializes the active drawable items from a linear operation log up to
 * `upToCount` (for instant linear time-travel / meeting replay scrubbing).
 *
 * Resolves `clear` checkpoints and per-author `undo`/`redo` tombstones cleanly.
 */
export function materializeLinearLog(
  ops: readonly BoardOperation[],
  upToCount: number = ops.length
): DrawableBoardOp[] {
  const limit = Math.max(0, Math.min(ops.length, Math.floor(upToCount)));
  const hidden = new Set<string>();
  let clearIndex = -1;

  for (let i = 0; i < limit; i++) {
    const op = ops[i]!;
    if (op.type === 'clear') {
      clearIndex = i;
      hidden.clear();
    } else if (op.type === 'undo') {
      hidden.add(op.targetOpId);
    } else if (op.type === 'redo') {
      hidden.delete(op.targetOpId);
    }
  }

  const active: DrawableBoardOp[] = [];
  for (let i = clearIndex + 1; i < limit; i++) {
    const op = ops[i]!;
    if (op.type === 'stroke' || op.type === 'shape' || op.type === 'text') {
      if (!hidden.has(op.id)) {
        active.push(op);
      }
    }
  }
  return active;
}

/**
 * Finds the most recent undoable operation belonging specifically to `authorId`
 * so one peer pressing Undo never erases another peer's concurrent work.
 */
export function findLastUndoableOpId(
  ops: readonly BoardOperation[],
  authorId: string
): string | null {
  const undone = new Set<string>();
  let clearIndex = -1;
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]!;
    if (op.type === 'clear') {
      clearIndex = i;
      undone.clear();
    } else if (op.type === 'undo') {
      undone.add(op.targetOpId);
    } else if (op.type === 'redo') {
      undone.delete(op.targetOpId);
    }
  }

  for (let i = ops.length - 1; i > clearIndex; i--) {
    const op = ops[i]!;
    if (
      op.authorId === authorId &&
      (op.type === 'stroke' || op.type === 'shape' || op.type === 'text') &&
      !undone.has(op.id)
    ) {
      return op.id;
    }
  }
  return null;
}

/**
 * Finds the most recently undone operation belonging specifically to `authorId`
 * so they can redo it without affecting other participants.
 */
export function findLastRedoableOpId(
  ops: readonly BoardOperation[],
  authorId: string
): string | null {
  const undoneStack: string[] = [];
  for (const op of ops) {
    if (op.type === 'clear') {
      undoneStack.length = 0;
    } else if (op.authorId === authorId && op.type === 'undo') {
      undoneStack.push(op.targetOpId);
    } else if (op.authorId === authorId && op.type === 'redo') {
      const idx = undoneStack.lastIndexOf(op.targetOpId);
      if (idx !== -1) undoneStack.splice(idx, 1);
    } else if (
      op.authorId === authorId &&
      (op.type === 'stroke' || op.type === 'shape' || op.type === 'text')
    ) {
      // Starting a fresh draw clears that author's redo branch
      undoneStack.length = 0;
    }
  }
  return undoneStack.length > 0 ? (undoneStack[undoneStack.length - 1] ?? null) : null;
}

/**
 * Serializes a linear board operation log into a compact portable JSON string.
 */
export function serializeLinearLog(ops: readonly BoardOperation[]): string {
  return JSON.stringify({
    format: 'goker-blackboard-linear-log',
    version: 4,
    logicalSize: [BOARD_LOGICAL_WIDTH, BOARD_LOGICAL_HEIGHT],
    ops,
  });
}

/**
 * Parses and validates a serialized linear log JSON string (or raw array).
 */
export function parseLinearLog(raw: string | unknown): BoardOperation[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  const candidate =
    Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { ops?: unknown }).ops)
        ? (parsed as { ops: unknown[] }).ops
        : [];

  const valid: BoardOperation[] = [];
  for (const item of candidate) {
    if (!item || typeof item !== 'object') continue;
    const o = item as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.seq !== 'number' || typeof o.authorId !== 'string') {
      continue;
    }
    if (
      o.type === 'stroke' ||
      o.type === 'shape' ||
      o.type === 'text' ||
      o.type === 'undo' ||
      o.type === 'redo' ||
      o.type === 'clear'
    ) {
      valid.push(item as BoardOperation);
    }
  }
  return mergeLinearLogs([], valid);
}

/**
 * Builds a clean standalone SVG document from a linear operation log.
 */
export function exportLogToSvg(
  ops: readonly BoardOperation[],
  background = '#141917',
  upToCount: number = ops.length
): string {
  const drawables = materializeLinearLog(ops, upToCount);
  const esc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const els: string[] = [
    `<rect width="${BOARD_LOGICAL_WIDTH}" height="${BOARD_LOGICAL_HEIGHT}" fill="${esc(background)}"/>`,
  ];

  for (const item of drawables) {
    if (item.type === 'stroke' && item.points.length > 0) {
      const strokeColor = item.tool === 'eraser' ? background : item.color;
      const d = pointsToSvgPath(item.points);
      els.push(
        `<path d="${d}" fill="none" stroke="${esc(strokeColor)}" stroke-width="${item.size}" stroke-linecap="round" stroke-linejoin="round" opacity="${item.opacity}"/>`
      );
    } else if (item.type === 'shape') {
      if (item.shape === 'rect') {
        const x = Math.min(item.x1, item.x2);
        const y = Math.min(item.y1, item.y2);
        const w = Math.abs(item.x2 - item.x1);
        const h = Math.abs(item.y2 - item.y1);
        els.push(
          `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="4" fill="none" stroke="${esc(item.color)}" stroke-width="${item.size}"/>`
        );
      } else if (item.shape === 'ellipse') {
        const cx = (item.x1 + item.x2) / 2;
        const cy = (item.y1 + item.y2) / 2;
        const rx = Math.abs(item.x2 - item.x1) / 2;
        const ry = Math.abs(item.y2 - item.y1) / 2;
        els.push(
          `<ellipse cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" rx="${rx.toFixed(1)}" ry="${ry.toFixed(1)}" fill="none" stroke="${esc(item.color)}" stroke-width="${item.size}"/>`
        );
      } else if (item.shape === 'arrow') {
        const angle = Math.atan2(item.y2 - item.y1, item.x2 - item.x1);
        const head = Math.max(10, item.size * 3.5);
        const ax = item.x2 - head * Math.cos(angle - Math.PI / 6);
        const ay = item.y2 - head * Math.sin(angle - Math.PI / 6);
        const bx = item.x2 - head * Math.cos(angle + Math.PI / 6);
        const by = item.y2 - head * Math.sin(angle + Math.PI / 6);
        els.push(
          `<path d="M${item.x1.toFixed(1)} ${item.y1.toFixed(1)} L${item.x2.toFixed(1)} ${item.y2.toFixed(1)} M${ax.toFixed(1)} ${ay.toFixed(1)} L${item.x2.toFixed(1)} ${item.y2.toFixed(1)} L${bx.toFixed(1)} ${by.toFixed(1)}" fill="none" stroke="${esc(item.color)}" stroke-width="${item.size}" stroke-linecap="round" stroke-linejoin="round"/>`
        );
      }
    } else if (item.type === 'text') {
      const fam = item.fontFamily ? `${item.fontFamily}, system-ui, sans-serif` : 'Outfit, system-ui, sans-serif';
      els.push(
        `<text x="${item.x.toFixed(1)}" y="${item.y.toFixed(1)}" fill="${esc(item.color)}" font-family="${esc(fam)}" font-size="${item.fontSize}" font-weight="500">${esc(item.text)}</text>`
      );
    }
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${BOARD_LOGICAL_WIDTH} ${BOARD_LOGICAL_HEIGHT}">${els.join('')}</svg>`;
}

function pointsToSvgPath(points: readonly BoardPoint[]): string {
  if (points.length === 1) {
    const p = points[0]!;
    return `M${p[0].toFixed(1)} ${p[1].toFixed(1)} l0.1 0`;
  }
  const first = points[0]!;
  let d = `M${first[0].toFixed(1)} ${first[1].toFixed(1)}`;
  for (let i = 1; i < points.length - 1; i++) {
    const cur = points[i]!;
    const next = points[i + 1]!;
    const mx = ((cur[0] + next[0]) / 2).toFixed(1);
    const my = ((cur[1] + next[1]) / 2).toFixed(1);
    d += ` Q${cur[0].toFixed(1)} ${cur[1].toFixed(1)} ${mx} ${my}`;
  }
  const last = points[points.length - 1]!;
  d += ` L${last[0].toFixed(1)} ${last[1].toFixed(1)}`;
  return d;
}

/**
 * Helper to create a properly typed per-author Undo operation.
 */
export function createUndoOp(
  ops: readonly BoardOperation[],
  author: { authorId: string; authorName: string; authorColor: string }
): UndoBoardOp | null {
  const targetOpId = findLastUndoableOpId(ops, author.authorId);
  if (!targetOpId) return null;
  return {
    id: createOpId(author.authorId),
    seq: nextSequence(ops),
    ts: Date.now(),
    authorId: author.authorId,
    authorName: author.authorName,
    authorColor: author.authorColor,
    type: 'undo',
    targetOpId,
  };
}

/**
 * Helper to create a properly typed per-author Redo operation.
 */
export function createRedoOp(
  ops: readonly BoardOperation[],
  author: { authorId: string; authorName: string; authorColor: string }
): RedoBoardOp | null {
  const targetOpId = findLastRedoableOpId(ops, author.authorId);
  if (!targetOpId) return null;
  return {
    id: createOpId(author.authorId),
    seq: nextSequence(ops),
    ts: Date.now(),
    authorId: author.authorId,
    authorName: author.authorName,
    authorColor: author.authorColor,
    type: 'redo',
    targetOpId,
  };
}
