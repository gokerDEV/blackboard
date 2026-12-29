'use client';

import * as React from 'react';
import { ActionButton, Button } from '@react-spectrum/s2';
import type { BoardPoint, BoardSkin } from '@goker/blackboard';
import { useBlackBoard, type UseBlackBoardOptions } from '../hooks/use-blackboard';

export interface BlackBoardProps extends UseBlackBoardOptions {
  skin?: BoardSkin;
}

export function BlackBoard({ skin = 'classic-2013', ...opts }: BlackBoardProps) {
  const bb = useBlackBoard(opts);
  const [draft, setDraft] = React.useState<BoardPoint[]>([]);
  const bg = skin === 'classic-2013' ? '#141b18' : '#fcfcfc';

  const toLogical = (e: React.PointerEvent<SVGSVGElement>): BoardPoint => {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - r.left) / Math.max(1, r.width)) * bb.logicalWidth,
      ((e.clientY - r.top) / Math.max(1, r.height)) * bb.logicalHeight,
    ];
  };

  return (
    <section style={{ borderRadius: 12, overflow: 'hidden', border: '1px solid var(--spectrum-gray-300)' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, padding: 10 }}>
        <div style={{ display: 'flex', gap: 6 }}>
          <Button variant={bb.tool === 'pen' ? 'premium' : 'secondary'} size="S" onPress={() => bb.setTool('pen')}>
            Pen
          </Button>
          <Button variant={bb.tool === 'highlighter' ? 'premium' : 'secondary'} size="S" onPress={() => bb.setTool('highlighter')}>
            Mark
          </Button>
          <Button variant={bb.tool === 'eraser' ? 'premium' : 'secondary'} size="S" onPress={() => bb.setTool('eraser')}>
            Erase
          </Button>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <ActionButton onPress={bb.undo}>Undo</ActionButton>
          <ActionButton onPress={bb.redo}>Redo</ActionButton>
          <ActionButton onPress={bb.clear}>Clear</ActionButton>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${bb.logicalWidth} ${bb.logicalHeight}`}
        style={{ background: bg, width: '100%', aspectRatio: '5 / 3', display: 'block', touchAction: 'none', cursor: 'crosshair' }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          setDraft([toLogical(e)]);
        }}
        onPointerMove={(e) => {
          if (draft.length === 0) return;
          setDraft((prev) => [...prev, toLogical(e)]);
        }}
        onPointerUp={() => {
          if (draft.length > 0) {
            bb.commitStroke(draft, bb.tool === 'highlighter' ? 'highlighter' : bb.tool === 'eraser' ? 'eraser' : 'pen');
            setDraft([]);
          }
        }}
      >
        {bb.drawables.map((item) =>
          item.type === 'stroke' ? (
            <polyline
              key={item.id}
              fill="none"
              stroke={item.tool === 'eraser' ? bg : item.color}
              strokeWidth={item.size}
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity={item.opacity}
              points={item.points.map((p) => `${p[0]},${p[1]}`).join(' ')}
            />
          ) : null
        )}
      </svg>
    </section>
  );
}
