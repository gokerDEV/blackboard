import { describe, expect, it } from 'bun:test';
import {
  createRedoOp,
  createUndoOp,
  exportLogToSvg,
  materializeLinearLog,
  mergeLinearLogs,
  parseLinearLog,
  serializeLinearLog,
  simplifyPoints,
} from '../src/log.js';
import type { BoardOperation } from '../src/types.js';

const alice = { authorId: 'alice', authorName: 'Alice', authorColor: '#38bdf8' };
const bob = { authorId: 'bob', authorName: 'Bob', authorColor: '#f97316' };

describe('blackboard deterministic linear operation log', () => {
  it('merges concurrent operations from 2 remote users into an identical canonical order', () => {
    const opA: BoardOperation = {
      id: 'a-1',
      seq: 1,
      ts: 1000,
      ...alice,
      type: 'stroke',
      tool: 'pen',
      color: '#fff',
      size: 4,
      opacity: 1,
      points: [[10, 10], [50, 50]],
    };
    const opB: BoardOperation = {
      id: 'b-1',
      seq: 1,
      ts: 1000,
      ...bob,
      type: 'stroke',
      tool: 'pen',
      color: '#f97316',
      size: 4,
      opacity: 1,
      points: [[200, 100], [260, 140]],
    };

    const mergedOnAlice = mergeLinearLogs([opA], [opB, opA]);
    const mergedOnBob = mergeLinearLogs([opB], [opA]);

    expect(mergedOnAlice).toEqual(mergedOnBob);
    expect(mergedOnAlice.map((o) => o.id)).toEqual(['a-1', 'b-1']);
  });

  it('isolates per-author undo/redo so Alice never erases Bob concurrent strokes', () => {
    let ops: BoardOperation[] = [
      {
        id: 'a-1',
        seq: 1,
        ts: 100,
        ...alice,
        type: 'stroke',
        tool: 'pen',
        color: '#fff',
        size: 4,
        opacity: 1,
        points: [[0, 0], [20, 20]],
      },
      {
        id: 'b-1',
        seq: 2,
        ts: 110,
        ...bob,
        type: 'stroke',
        tool: 'pen',
        color: '#f97316',
        size: 4,
        opacity: 1,
        points: [[100, 100], [150, 150]],
      },
    ];

    const undoAlice = createUndoOp(ops, alice);
    expect(undoAlice?.targetOpId).toBe('a-1');
    ops = mergeLinearLogs(ops, [undoAlice!]);

    // Bob's stroke remains visible while Alice's stroke is undone
    expect(materializeLinearLog(ops).map((d) => d.id)).toEqual(['b-1']);

    // Linear replay scrubbing back to step 2 shows BOTH strokes before Alice's undo!
    expect(materializeLinearLog(ops, 2).map((d) => d.id)).toEqual(['a-1', 'b-1']);

    // Alice redoes her stroke cleanly
    const redoAlice = createRedoOp(ops, alice);
    expect(redoAlice?.targetOpId).toBe('a-1');
    ops = mergeLinearLogs(ops, [redoAlice!]);
    expect(materializeLinearLog(ops).map((d) => d.id)).toEqual(['a-1', 'b-1']);
  });

  it('serializes, parses, simplifies polylines, and exports clean vector SVG', () => {
    const simplified = simplifyPoints([[0, 0], [0.2, 0.2], [50, 50], [50.1, 50.1], [100, 100]], 2);
    expect(simplified.length).toBe(3);

    const ops: BoardOperation[] = [
      {
        id: 'a-1',
        seq: 1,
        ts: 100,
        ...alice,
        type: 'stroke',
        tool: 'pen',
        color: '#ffffff',
        size: 4,
        opacity: 1,
        points: [[10, 10], [80, 90]],
      },
      {
        id: 'b-2',
        seq: 2,
        ts: 120,
        ...bob,
        type: 'text',
        x: 120,
        y: 80,
        text: 'Hello <Meeting>',
        color: '#f97316',
        fontSize: 24,
      },
    ];

    const json = serializeLinearLog(ops);
    const restored = parseLinearLog(json);
    expect(restored).toEqual(ops);

    const svg = exportLogToSvg(restored, '#141b18');
    expect(svg).toContain('<svg');
    expect(svg).toContain('<path ');
    expect(svg).toContain('Hello &lt;Meeting&gt;');
  });
});
