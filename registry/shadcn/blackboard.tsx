'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import type { BoardPoint, BoardSkin, BoardTool } from '@goker/blackboard';
import { useBlackBoard, type UseBlackBoardOptions } from '../hooks/use-blackboard';

export interface BlackBoardProps extends UseBlackBoardOptions {
  skin?: BoardSkin;
  className?: string;
}

const TOOLS: Array<{ id: BoardTool; label: string }> = [
  { id: 'pen', label: 'Pen' },
  { id: 'highlighter', label: 'Mark' },
  { id: 'eraser', label: 'Erase' },
];

export function BlackBoard({ skin = 'classic-2013', className = '', ...opts }: BlackBoardProps) {
  const bb = useBlackBoard(opts);
  const [draft, setDraft] = React.useState<BoardPoint[]>([]);
  const bg = skin === 'classic-2013' ? '#141b18' : 'var(--background, #fcfcfc)';

  const toLogical = (e: React.PointerEvent<SVGSVGElement>): BoardPoint => {
    const r = e.currentTarget.getBoundingClientRect();
    return [
      ((e.clientX - r.left) / Math.max(1, r.width)) * bb.logicalWidth,
      ((e.clientY - r.top) / Math.max(1, r.height)) * bb.logicalHeight,
    ];
  };

  return (
    <div className={`overflow-hidden rounded-xl border bg-card text-card-foreground ${className}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {TOOLS.map((t) => (
            <Button
              key={t.id}
              type="button"
              size="sm"
              variant={bb.tool === t.id ? 'default' : 'outline'}
              className="h-7 rounded-full px-3 text-xs"
              onClick={() => bb.setTool(t.id)}
            >
              {t.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-3 text-xs" onClick={bb.undo}>
            Undo
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-3 text-xs" onClick={bb.redo}>
            Redo
          </Button>
          <Button type="button" size="sm" variant="outline" className="h-7 rounded-full px-3 text-xs" onClick={bb.clear}>
            Clear
          </Button>
        </div>
      </div>

      <svg
        viewBox={`0 0 ${bb.logicalWidth} ${bb.logicalHeight}`}
        style={{ background: bg }}
        className="aspect-[5/3] w-full touch-none cursor-crosshair block"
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
        {draft.length > 1 && (
          <polyline
            fill="none"
            stroke={bb.tool === 'eraser' ? bg : bb.color}
            strokeWidth={bb.size}
            strokeLinecap="round"
            strokeLinejoin="round"
            points={draft.map((p) => `${p[0]},${p[1]}`).join(' ')}
          />
        )}
      </svg>

      <div className="flex items-center gap-3 border-t bg-muted/40 px-3 py-2 font-mono text-[11px] text-muted-foreground">
        <input
          type="range"
          min={0}
          max={bb.ops.length}
          value={bb.replayCount ?? bb.ops.length}
          onChange={(e) => {
            const v = Number(e.target.value);
            bb.setReplayCount(v >= bb.ops.length ? null : v);
          }}
          className="flex-1"
          aria-label="Replay linear log"
        />
        <span>{bb.ops.length} ops</span>
      </div>
    </div>
  );
}
