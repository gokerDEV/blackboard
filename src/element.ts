/**
 * Zero-dependency real-time collaborative `<black-board>` Web Component with
 * simultaneous multi-user drawing, live remote cursors, linear append-only
 * operation log, per-author undo/redo, time-travel replay scrubber, laser
 * pointer, vector SVG/JSON/PNG export, and pluggable BroadcastChannel or
 * WebSocket sync.
 *
 * @example
 * ```html
 * <script type="module" src="https://unpkg.com/@goker/blackboard/dist/element.js"></script>
 * <black-board room="standup-42" user="Alice" color="#3b82f6" skin="classic-2013"></black-board>
 * ```
 *
 * @module
 */

import {
  BOARD_LOGICAL_HEIGHT,
  BOARD_LOGICAL_WIDTH,
  createOpId,
  createRedoOp,
  createUndoOp,
  exportLogToSvg,
  materializeLinearLog,
  mergeLinearLogs,
  nextSequence,
  parseLinearLog,
  serializeLinearLog,
  simplifyPoints,
} from './log.js';
import { applyElementStyles } from './styles.js';
import { BroadcastChannelSyncAdapter, WebSocketSyncAdapter } from './sync.js';
import type {
  BoardOperation,
  BoardPoint,
  BoardSkin,
  BoardSyncAdapter,
  BoardSyncMessage,
  BoardTool,
  DrawableBoardOp,
  LiveStrokePacket,
  PeerCursor,
} from './types.js';

const BaseHTMLElement =
  typeof HTMLElement !== 'undefined' ? HTMLElement : (class {} as unknown as typeof HTMLElement);

const CHALK_COLORS = ['#f4f4f5', '#f97316', '#38bdf8', '#22c55e', '#facc15', '#ec4899'];
const LIGHT_COLORS = ['#111113', '#ef4444', '#2563eb', '#16a34a', '#d97706', '#9333ea'];

interface LaserTrail {
  points: BoardPoint[];
  color: string;
  createdAt: number;
}

/**
 * Real-time collaborative `<black-board>` Custom Element backed by a
 * deterministic linear operation log.
 */
export class BlackBoardElement extends BaseHTMLElement {
  /** Observed HTML attributes for room, identity, sync URL, and visual skin. */
  static readonly observedAttributes = [
    'room',
    'user',
    'author-id',
    'color',
    'ws-url',
    'skin',
    'readonly',
  ] as const;

  #abort: AbortController | null = null;
  #adapter: BoardSyncAdapter | null = null;
  #unsubAdapter: (() => void) | null = null;
  #ownsAdapter = false;
  #resizeObserver: ResizeObserver | null = null;

  #authorId = `peer-${Math.random().toString(36).slice(2, 8)}`;
  #ops: BoardOperation[] = [];
  #replayCount: number | null = null; // null = live edge
  #replayTimer: ReturnType<typeof setInterval> | null = null;

  #tool: BoardTool = 'pen';
  #inkColor = '#f4f4f5';
  #brushSize = 4;
  #fontFamily = 'Caveat';
  #fontSize = 32;
  #activeTextInput: HTMLInputElement | null = null;

  // Local drawing state
  #drawing = false;
  #activeStrokeId = '';
  #activePoints: BoardPoint[] = [];
  #shapeStart: { x: number; y: number } | null = null;
  #shapeCurrent: { x: number; y: number } | null = null;
  #lastBroadcastAt = 0;

  // Remote presence & ephemeral laser state
  #remoteLive = new Map<string, LiveStrokePacket>();
  #remoteCursors = new Map<string, PeerCursor>();
  #laserTrails: LaserTrail[] = [];
  #laserRaf = 0;
  #rafId = 0;

  // DOM refs
  #stage!: HTMLDivElement;
  #canvas!: HTMLCanvasElement;
  #cursorLayer!: HTMLDivElement;
  #peerBadge!: HTMLSpanElement;
  #toolBtns!: HTMLButtonElement[];
  #swatchWrap!: HTMLDivElement;
  #fontSelect!: HTMLSelectElement;
  #sizeInput!: HTMLInputElement;
  #sizeLabel!: HTMLSpanElement;
  #undoBtn!: HTMLButtonElement;
  #redoBtn!: HTMLButtonElement;
  #clearBtn!: HTMLButtonElement;
  #replayPlayBtn!: HTMLButtonElement;
  #replayRange!: HTMLInputElement;
  #logMeta!: HTMLSpanElement;
  #svgBtn!: HTMLButtonElement;
  #jsonBtn!: HTMLButtonElement;

  /** Initializes open Shadow DOM, canvas surface, toolbars, and timeline scrubber. */
  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    applyElementStyles(root);
    root.innerHTML = `
      <div class="shell">
        <div class="topbar" part="toolbar">
          <div class="group">
            <span class="peer-pill"><span class="peer-dot"></span><span class="peer-name">You</span></span>
            <button type="button" class="tool-btn is-active" data-tool="pen">Pen</button>
            <button type="button" class="tool-btn" data-tool="highlighter">Mark</button>
            <button type="button" class="tool-btn btn-shape" data-tool="arrow">Arrow</button>
            <button type="button" class="tool-btn btn-shape" data-tool="rect">Rect</button>
            <button type="button" class="tool-btn btn-shape" data-tool="text">Text</button>
            <button type="button" class="tool-btn" data-tool="laser">Laser</button>
            <button type="button" class="tool-btn" data-tool="eraser">Erase</button>
          </div>
          <div class="group">
            <div class="group swatches"></div>
            <select class="font-select" aria-label="Text font" title="Font family">
              <option value="Caveat">Chalk (Caveat)</option>
              <option value="Outfit">Sans (Outfit)</option>
              <option value="Paper Mono">Mono</option>
              <option value="Georgia">Serif</option>
            </select>
            <label class="size-wrap" title="Brush or text size">
              <input type="range" class="size-input" min="2" max="18" value="4" aria-label="Brush or text size" />
              <span class="size-label">4px</span>
            </label>
            <button type="button" class="tool-btn btn-undo" title="Undo your last stroke">Undo</button>
            <button type="button" class="tool-btn btn-redo" title="Redo">Redo</button>
            <button type="button" class="tool-btn btn-clear" title="Clear board">Clear</button>
          </div>
        </div>

        <div class="stage" part="stage">
          <canvas class="board-canvas"></canvas>
          <div class="cursor-layer"></div>
        </div>

        <div class="bottombar" part="timeline">
          <div class="replay-group">
            <button type="button" class="tool-btn btn-replay">Replay</button>
            <input type="range" class="replay-range" min="0" max="0" value="0" aria-label="Linear history scrubber" />
            <span class="log-meta">0 ops · live</span>
          </div>
          <div class="group btn-export">
            <button type="button" class="tool-btn btn-svg">SVG</button>
            <button type="button" class="tool-btn btn-json">JSON Log</button>
          </div>
        </div>
      </div>
    `;

    const q = <T extends Element>(sel: string) => root.querySelector<T>(sel)!;
    this.#stage = q('.stage');
    this.#canvas = q('.board-canvas');
    this.#cursorLayer = q('.cursor-layer');
    this.#peerBadge = q('.peer-pill');
    this.#toolBtns = Array.from(root.querySelectorAll<HTMLButtonElement>('[data-tool]'));
    this.#swatchWrap = q('.swatches');
    this.#fontSelect = q('.font-select');
    this.#sizeInput = q('.size-input');
    this.#sizeLabel = q('.size-label');
    this.#undoBtn = q('.btn-undo');
    this.#redoBtn = q('.btn-redo');
    this.#clearBtn = q('.btn-clear');
    this.#replayPlayBtn = q('.btn-replay');
    this.#replayRange = q('.replay-range');
    this.#logMeta = q('.log-meta');
    this.#svgBtn = q('.btn-svg');
    this.#jsonBtn = q('.btn-json');
  }

  /** Connects pointer listeners, resize observer, and real-time sync transport. */
  connectedCallback(): void {
    if (this.#abort) return;
    this.#abort = new AbortController();
    const { signal } = this.#abort;

    if (this.getAttribute('author-id')) {
      this.#authorId = this.getAttribute('author-id')!;
    }
    this.#syncSkinPalette();
    this.#syncIdentityBadge();
    this.#connectDefaultAdapter();

    if (typeof ResizeObserver !== 'undefined') {
      this.#resizeObserver = new ResizeObserver(() => this.#scheduleRender());
      this.#resizeObserver.observe(this.#stage);
    }

    for (const btn of this.#toolBtns) {
      btn.addEventListener(
        'click',
        () => {
          const t = btn.dataset.tool as BoardTool | undefined;
          if (!t) return;
          this.#tool = t;
          this.#toolBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
          this.#syncToolControls();
        },
        { signal }
      );
    }

    this.#fontSelect.addEventListener(
      'change',
      () => {
        this.#fontFamily = this.#fontSelect.value || 'Caveat';
        if (this.#activeTextInput) {
          this.#activeTextInput.style.fontFamily = this.#resolveFontStack(this.#fontFamily);
          this.#activeTextInput.focus();
        }
      },
      { signal }
    );

    this.#sizeInput.addEventListener(
      'input',
      () => {
        const val = Number(this.#sizeInput.value) || 4;
        if (this.#tool === 'text') {
          this.#fontSize = val;
          this.#sizeLabel.textContent = `${val}px`;
          if (this.#activeTextInput) {
            const rect = this.#stage.getBoundingClientRect();
            const scale = Math.max(0.4, (rect.width || 600) / BOARD_LOGICAL_WIDTH);
            this.#activeTextInput.style.fontSize = `${Math.round(val * scale)}px`;
          }
        } else {
          this.#brushSize = val;
          this.#sizeLabel.textContent = `${val}px`;
        }
      },
      { signal }
    );

    this.#syncToolControls();

    this.#undoBtn.addEventListener('click', () => this.undo(), { signal });
    this.#redoBtn.addEventListener('click', () => this.redo(), { signal });
    this.#clearBtn.addEventListener('click', () => this.clear(), { signal });

    this.#replayRange.addEventListener(
      'input',
      () => {
        this.#stopReplay();
        const val = Number(this.#replayRange.value);
        this.#replayCount = val >= this.#ops.length ? null : val;
        this.#syncTimelineUI();
        this.#scheduleRender();
      },
      { signal }
    );

    this.#replayPlayBtn.addEventListener('click', () => this.#toggleReplay(), { signal });
    this.#svgBtn.addEventListener('click', () => this.#downloadSvg(), { signal });
    this.#jsonBtn.addEventListener('click', () => this.#downloadJson(), { signal });

    this.#stage.addEventListener('pointerdown', (e) => this.#onPointerDown(e), { signal });
    this.#stage.addEventListener('pointermove', (e) => this.#onPointerMove(e), { signal });
    this.#stage.addEventListener('pointerup', (e) => this.#onPointerUp(e), { signal });
    this.#stage.addEventListener('pointercancel', (e) => this.#onPointerUp(e), { signal });

    this.#syncTimelineUI();
    this.#scheduleRender();
  }

  /** Cleans up listeners, timers, and owned sync adapters on disconnect. */
  disconnectedCallback(): void {
    this.#abort?.abort();
    this.#abort = null;
    this.#resizeObserver?.disconnect();
    this.#resizeObserver = null;
    this.#stopReplay();
    if (this.#rafId) {
      cancelAnimationFrame(this.#rafId);
      this.#rafId = 0;
    }
    if (this.#laserRaf) {
      cancelAnimationFrame(this.#laserRaf);
      this.#laserRaf = 0;
    }
    this.#detachAdapter();
  }

  /** Reacts to room, user, skin, or WebSocket URL attribute changes. */
  attributeChangedCallback(name: string, oldVal: string | null, newVal: string | null): void {
    if (oldVal === newVal || !this.isConnected) return;
    if (name === 'author-id' && newVal) this.#authorId = newVal;
    if (name === 'user' || name === 'color') this.#syncIdentityBadge();
    if (name === 'skin') {
      this.#syncSkinPalette();
      this.#scheduleRender();
    }
    if ((name === 'room' || name === 'ws-url') && this.#ownsAdapter) {
      this.#connectDefaultAdapter();
    }
  }

  /** Collaboration room identifier. */
  get room(): string {
    return this.getAttribute('room') || 'default';
  }
  set room(val: string) {
    this.setAttribute('room', val);
  }

  /** Participant display name shown on remote cursors. */
  get user(): string {
    return this.getAttribute('user') || 'Guest';
  }
  set user(val: string) {
    this.setAttribute('user', val);
  }

  /** Participant cursor & identity badge color. */
  get authorColor(): string {
    return this.getAttribute('color') || '#38bdf8';
  }

  /** Visual skin (`classic-2013`, `modern`, or `minimal`). */
  get skin(): BoardSkin {
    return (this.getAttribute('skin') as BoardSkin) || 'classic-2013';
  }
  set skin(val: BoardSkin) {
    this.setAttribute('skin', val);
  }

  /** Unique participant ID for per-author undo/redo isolation. */
  get authorId(): string {
    return this.#authorId;
  }

  /** Attaches a custom {@link BoardSyncAdapter} (e.g. `InMemoryRoomHub` or `WebSocketSyncAdapter`). */
  setSyncAdapter(adapter: BoardSyncAdapter | null): void {
    this.#detachAdapter();
    if (!adapter) return;
    this.#adapter = adapter;
    this.#ownsAdapter = false;
    this.#unsubAdapter = adapter.subscribe((msg) => this.#onSyncMessage(msg));
    adapter.send({ kind: 'sync-request', room: this.room, authorId: this.#authorId });
  }

  /** Returns a shallow copy of the deterministic linear operation log. */
  getLinearLog(): BoardOperation[] {
    return [...this.#ops];
  }

  /** Loads and merges an external linear JSON log or operation array. */
  loadLinearLog(input: string | BoardOperation[]): void {
    const parsed = Array.isArray(input) ? mergeLinearLogs([], input) : parseLinearLog(input);
    this.#ops = mergeLinearLogs(this.#ops, parsed);
    this.#replayCount = null;
    this.#syncTimelineUI();
    this.#scheduleRender();
  }

  /** Exports the linear operation log as a portable JSON string. */
  exportJson(): string {
    return serializeLinearLog(this.#ops);
  }

  /** Exports the current materialized board as a crisp vector SVG string. */
  exportSvg(): string {
    const bg = this.skin === 'classic-2013' ? '#141b18' : '#fcfcfc';
    return exportLogToSvg(this.#ops, bg, this.#replayCount ?? this.#ops.length);
  }

  /** Appends a per-author Undo operation (never erases another peer's strokes). */
  undo(): void {
    const op = createUndoOp(this.#ops, this.#getAuthorMeta());
    if (op) this.#commitOp(op);
  }

  /** Appends a per-author Redo operation. */
  redo(): void {
    const op = createRedoOp(this.#ops, this.#getAuthorMeta());
    if (op) this.#commitOp(op);
  }

  /** Appends a linear Clear checkpoint operation (replayable & broadcast to room). */
  clear(): void {
    const op: BoardOperation = {
      id: createOpId(this.#authorId),
      seq: nextSequence(this.#ops),
      ts: Date.now(),
      ...this.#getAuthorMeta(),
      type: 'clear',
    };
    this.#commitOp(op);
  }

  // ── Sync & Operation Log Handling ──────────────────────────────────────────

  #getAuthorMeta() {
    return {
      authorId: this.#authorId,
      authorName: this.user,
      authorColor: this.authorColor,
    };
  }

  #connectDefaultAdapter(): void {
    this.#detachAdapter();
    const wsUrl = this.getAttribute('ws-url')?.trim();
    const adapter: BoardSyncAdapter = wsUrl
      ? new WebSocketSyncAdapter(wsUrl)
      : new BroadcastChannelSyncAdapter(this.room);
    this.#adapter = adapter;
    this.#ownsAdapter = true;
    this.#unsubAdapter = adapter.subscribe((msg) => this.#onSyncMessage(msg));
    adapter.send({ kind: 'sync-request', room: this.room, authorId: this.#authorId });
  }

  #detachAdapter(): void {
    this.#unsubAdapter?.();
    this.#unsubAdapter = null;
    if (this.#ownsAdapter) {
      this.#adapter?.close();
    }
    this.#adapter = null;
    this.#ownsAdapter = false;
  }

  #commitOp(op: BoardOperation): void {
    this.#ops = mergeLinearLogs(this.#ops, [op]);
    this.#replayCount = null;
    this.#adapter?.send({ kind: 'op', room: this.room, op });
    this.#syncTimelineUI();
    this.#scheduleRender();
    this.dispatchEvent(
      new CustomEvent('bb:op', {
        detail: { op, count: this.#ops.length },
        bubbles: true,
        composed: true,
      })
    );
  }

  #onSyncMessage(msg: BoardSyncMessage): void {
    if (msg.room !== this.room) return;

    if (msg.kind === 'op') {
      if (msg.op.authorId === this.#authorId) return;
      this.#remoteLive.delete(msg.op.authorId);
      this.#ops = mergeLinearLogs(this.#ops, [msg.op]);
      this.#syncTimelineUI();
      this.#scheduleRender();
      return;
    }

    if (msg.kind === 'live') {
      if (msg.authorId === this.#authorId) return;
      if (msg.stroke) {
        if (msg.stroke.tool === 'laser') {
          this.#laserTrails.push({
            points: msg.stroke.points,
            color: msg.stroke.color,
            createdAt: Date.now(),
          });
          this.#kickLaserLoop();
        } else {
          this.#remoteLive.set(msg.authorId, msg.stroke);
        }
      } else {
        this.#remoteLive.delete(msg.authorId);
      }
      this.#scheduleRender();
      return;
    }

    if (msg.kind === 'cursor') {
      if (msg.cursor.authorId === this.#authorId) return;
      this.#remoteCursors.set(msg.cursor.authorId, msg.cursor);
      this.#renderCursors();
      return;
    }

    if (msg.kind === 'sync-request' && msg.authorId !== this.#authorId && this.#ops.length > 0) {
      this.#adapter?.send({
        kind: 'sync-snapshot',
        room: this.room,
        authorId: this.#authorId,
        ops: this.#ops,
      });
      return;
    }

    if (msg.kind === 'sync-snapshot' && msg.authorId !== this.#authorId) {
      this.#ops = mergeLinearLogs(this.#ops, msg.ops);
      this.#syncTimelineUI();
      this.#scheduleRender();
    }
  }

  // ── Pointer Drawing & Text Input ───────────────────────────────────────────

  #toLogical(e: PointerEvent): [number, number] {
    const rect = this.#stage.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    const x = Math.round(((e.clientX - rect.left) / w) * BOARD_LOGICAL_WIDTH * 10) / 10;
    const y = Math.round(((e.clientY - rect.top) / h) * BOARD_LOGICAL_HEIGHT * 10) / 10;
    return [x, y];
  }

  #onPointerDown(e: PointerEvent): void {
    if (this.hasAttribute('readonly') || e.button !== 0) return;
    if ((e.target as HTMLElement)?.tagName === 'INPUT') return;

    this.#stopReplay();
    this.#replayCount = null;

    const [x, y] = this.#toLogical(e);
    if (this.#tool === 'text') {
      e.preventDefault();
      e.stopPropagation();
      this.#spawnTextInput(x, y, e);
      return;
    }

    this.#stage.setPointerCapture?.(e.pointerId);
    this.#drawing = true;
    this.#activeStrokeId = createOpId(this.#authorId);

    if (this.#tool === 'arrow' || this.#tool === 'rect' || this.#tool === 'ellipse') {
      this.#shapeStart = { x, y };
      this.#shapeCurrent = { x, y };
    } else {
      this.#activePoints = [[x, y, Math.round((e.pressure || 0.5) * 100) / 100]];
    }
    this.#scheduleRender();
  }

  #onPointerMove(e: PointerEvent): void {
    const [x, y] = this.#toLogical(e);
    const now = Date.now();

    if (now - this.#lastBroadcastAt >= 32) {
      this.#lastBroadcastAt = now;
      this.#adapter?.send({
        kind: 'cursor',
        room: this.room,
        cursor: {
          ...this.#getAuthorMeta(),
          x,
          y,
          tool: this.#tool,
          updatedAt: now,
        },
      });
    }

    if (!this.#drawing) return;

    if (this.#shapeStart) {
      this.#shapeCurrent = { x, y };
      this.#scheduleRender();
      return;
    }

    const pt: BoardPoint = [x, y, Math.round((e.pressure || 0.5) * 100) / 100];
    this.#activePoints.push(pt);

    if (this.#tool === 'laser') {
      this.#laserTrails.push({
        points: this.#activePoints.slice(-14),
        color: '#ef4444',
        createdAt: now,
      });
      this.#kickLaserLoop();
    }

    if (this.#adapter && (this.#activePoints.length % 2 === 0 || this.#tool === 'laser')) {
      const live: LiveStrokePacket = {
        id: this.#activeStrokeId,
        ...this.#getAuthorMeta(),
        tool:
          this.#tool === 'highlighter'
            ? 'highlighter'
            : this.#tool === 'eraser'
              ? 'eraser'
              : this.#tool === 'laser'
                ? 'laser'
                : 'pen',
        color: this.#tool === 'laser' ? '#ef4444' : this.#inkColor,
        size: this.#tool === 'highlighter' ? this.#brushSize * 3.2 : this.#tool === 'eraser' ? this.#brushSize * 3.5 : this.#brushSize,
        opacity: this.#tool === 'highlighter' ? 0.34 : 1,
        points: this.#tool === 'laser' ? this.#activePoints.slice(-14) : this.#activePoints,
      };
      this.#adapter.send({ kind: 'live', room: this.room, authorId: this.#authorId, stroke: live });
    }
    this.#scheduleRender();
  }

  #onPointerUp(e: PointerEvent): void {
    if (!this.#drawing) return;
    this.#drawing = false;

    if (this.#shapeStart && this.#shapeCurrent) {
      const { x: x1, y: y1 } = this.#shapeStart;
      const { x: x2, y: y2 } = this.#shapeCurrent;
      this.#shapeStart = null;
      this.#shapeCurrent = null;
      if (Math.hypot(x2 - x1, y2 - y1) >= 4) {
        this.#commitOp({
          id: this.#activeStrokeId,
          seq: nextSequence(this.#ops),
          ts: Date.now(),
          ...this.#getAuthorMeta(),
          type: 'shape',
          shape: this.#tool as 'arrow' | 'rect' | 'ellipse',
          color: this.#inkColor,
          size: this.#brushSize,
          x1,
          y1,
          x2,
          y2,
        });
      }
      return;
    }

    this.#adapter?.send({ kind: 'live', room: this.room, authorId: this.#authorId, stroke: null });

    if (this.#tool === 'laser') {
      this.#activePoints = [];
      return;
    }

    const pts = simplifyPoints(this.#activePoints);
    this.#activePoints = [];
    if (pts.length === 0) return;

    this.#commitOp({
      id: this.#activeStrokeId,
      seq: nextSequence(this.#ops),
      ts: Date.now(),
      ...this.#getAuthorMeta(),
      type: 'stroke',
      tool:
        this.#tool === 'highlighter'
          ? 'highlighter'
          : this.#tool === 'eraser'
            ? 'eraser'
            : 'pen',
      color: this.#inkColor,
      size:
        this.#tool === 'highlighter'
          ? this.#brushSize * 3.2
          : this.#tool === 'eraser'
            ? this.#brushSize * 3.5
            : this.#brushSize,
      opacity: this.#tool === 'highlighter' ? 0.34 : 1,
      points: pts,
    });
    void e;
  }

  #resolveFontStack(family: string): string {
    if (family === 'Caveat') return `'Caveat', 'Shadows Into Light', cursive`;
    if (family === 'Paper Mono') return `'Paper Mono', ui-monospace, monospace`;
    if (family === 'Georgia') return `Georgia, 'Times New Roman', serif`;
    return `'Outfit', system-ui, sans-serif`;
  }

  #syncToolControls(): void {
    const isText = this.#tool === 'text';
    this.#fontSelect.hidden = !isText;
    this.#stage.style.cursor = isText ? 'text' : 'crosshair';
    if (isText) {
      this.#sizeInput.min = '16';
      this.#sizeInput.max = '72';
      this.#sizeInput.value = String(this.#fontSize);
      this.#sizeLabel.textContent = `${this.#fontSize}px`;
    } else {
      this.#sizeInput.min = '2';
      this.#sizeInput.max = '18';
      this.#sizeInput.value = String(this.#brushSize);
      this.#sizeLabel.textContent = `${this.#brushSize}px`;
    }
  }

  #spawnTextInput(x: number, y: number, e: PointerEvent): void {
    // Commit any open text input first before opening a new one
    if (this.#activeTextInput) {
      this.#activeTextInput.blur();
    }

    const rect = this.#stage.getBoundingClientRect();
    const scale = Math.max(0.4, (rect.width || 600) / BOARD_LOGICAL_WIDTH);
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'text-input-float';
    input.placeholder = 'Type & press Enter…';
    input.style.left = `${Math.max(8, Math.min(Math.max(8, rect.width - 170), e.clientX - rect.left))}px`;
    input.style.top = `${Math.max(8, Math.min(Math.max(8, rect.height - 46), e.clientY - rect.top - 16))}px`;
    input.style.fontFamily = this.#resolveFontStack(this.#fontFamily);
    input.style.fontSize = `${Math.round(this.#fontSize * scale)}px`;
    input.style.color = this.#inkColor;
    input.addEventListener('pointerdown', (pe) => pe.stopPropagation());

    this.#stage.appendChild(input);
    this.#activeTextInput = input;

    const openedAt = Date.now();
    let committed = false;
    const finish = (cancel = false) => {
      if (committed) return;
      committed = true;
      if (this.#activeTextInput === input) this.#activeTextInput = null;
      const text = cancel ? '' : input.value.trim();
      input.remove();
      if (!text) return;
      this.#commitOp({
        id: createOpId(this.#authorId),
        seq: nextSequence(this.#ops),
        ts: Date.now(),
        ...this.#getAuthorMeta(),
        type: 'text',
        x,
        y,
        text,
        color: this.#inkColor,
        fontSize: this.#fontSize,
        fontFamily: this.#fontFamily,
      });
    };

    input.addEventListener('keydown', (ke) => {
      ke.stopPropagation();
      if (ke.key === 'Enter') {
        ke.preventDefault();
        finish(false);
      } else if (ke.key === 'Escape') {
        ke.preventDefault();
        finish(true);
      }
    });

    input.addEventListener('blur', () => {
      // Guard against immediate synthetic blur fired during the opening pointerdown/pointerup cycle
      if (Date.now() - openedAt < 140) {
        input.focus();
        return;
      }
      finish(false);
    });

    input.focus();
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => {
        if (!committed) input.focus();
      });
    }
  }

  // ── Rendering ──────────────────────────────────────────────────────────────

  #scheduleRender(): void {
    if (this.#rafId) return;
    if (typeof requestAnimationFrame === 'undefined') {
      this.#renderCanvas();
      return;
    }
    this.#rafId = requestAnimationFrame(() => {
      this.#rafId = 0;
      this.#renderCanvas();
    });
  }

  #kickLaserLoop(): void {
    if (this.#laserRaf || typeof requestAnimationFrame === 'undefined') return;
    const step = () => {
      const now = Date.now();
      this.#laserTrails = this.#laserTrails.filter((t) => now - t.createdAt < 1100);
      this.#renderCanvas();
      if (this.#laserTrails.length > 0) {
        this.#laserRaf = requestAnimationFrame(step);
      } else {
        this.#laserRaf = 0;
      }
    };
    this.#laserRaf = requestAnimationFrame(step);
  }

  #renderCanvas(): void {
    const rect = this.#stage.getBoundingClientRect();
    const cssW = Math.max(1, rect.width || 600);
    const cssH = Math.max(1, rect.height || 360);
    const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    const targetW = Math.round(cssW * dpr);
    const targetH = Math.round(cssH * dpr);
    if (this.#canvas.width !== targetW || this.#canvas.height !== targetH) {
      this.#canvas.width = targetW;
      this.#canvas.height = targetH;
    }

    const ctx = this.#canvas.getContext('2d');
    if (!ctx) return;

    const sx = cssW / BOARD_LOGICAL_WIDTH;
    const sy = cssH / BOARD_LOGICAL_HEIGHT;

    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.scale(sx, sy);

    // 1. Committed materialized linear log (supports time-travel replay!)
    const drawables = materializeLinearLog(this.#ops, this.#replayCount ?? this.#ops.length);
    for (const item of drawables) {
      this.#drawItem(ctx, item);
    }

    // 2. Remote live in-progress strokes (real-time streaming!)
    if (this.#replayCount === null) {
      for (const live of this.#remoteLive.values()) {
        this.#drawStroke(ctx, live.points, live.color, live.size, live.opacity, live.tool === 'eraser');
      }
    }

    // 3. Local in-progress stroke or shape preview
    if (this.#drawing) {
      if (this.#shapeStart && this.#shapeCurrent) {
        this.#drawShape(
          ctx,
          this.#tool as 'arrow' | 'rect' | 'ellipse',
          this.#inkColor,
          this.#brushSize,
          this.#shapeStart.x,
          this.#shapeStart.y,
          this.#shapeCurrent.x,
          this.#shapeCurrent.y
        );
      } else if (this.#activePoints.length > 0 && this.#tool !== 'laser') {
        const size =
          this.#tool === 'highlighter'
            ? this.#brushSize * 3.2
            : this.#tool === 'eraser'
              ? this.#brushSize * 3.5
              : this.#brushSize;
        this.#drawStroke(
          ctx,
          this.#activePoints,
          this.#inkColor,
          size,
          this.#tool === 'highlighter' ? 0.34 : 1,
          this.#tool === 'eraser'
        );
      }
    }

    // 4. Ephemeral meeting laser pointer trails
    const now = Date.now();
    for (const trail of this.#laserTrails) {
      const age = (now - trail.createdAt) / 1100;
      if (age >= 1) continue;
      this.#drawStroke(ctx, trail.points, trail.color, 5, Math.max(0, 1 - age), false);
    }

    ctx.restore();
  }

  #drawItem(ctx: CanvasRenderingContext2D, item: DrawableBoardOp): void {
    if (item.type === 'stroke') {
      this.#drawStroke(ctx, item.points, item.color, item.size, item.opacity, item.tool === 'eraser');
    } else if (item.type === 'shape') {
      this.#drawShape(ctx, item.shape, item.color, item.size, item.x1, item.y1, item.x2, item.y2);
    } else if (item.type === 'text') {
      ctx.save();
      ctx.fillStyle = item.color;
      const stack = this.#resolveFontStack(item.fontFamily || 'Outfit');
      ctx.font = `600 ${item.fontSize}px ${stack}`;
      ctx.fillText(item.text, item.x, item.y);
      ctx.restore();
    }
  }

  #drawStroke(
    ctx: CanvasRenderingContext2D,
    points: readonly BoardPoint[],
    color: string,
    size: number,
    opacity: number,
    isEraser = false
  ): void {
    if (points.length === 0) return;
    ctx.save();
    if (isEraser) {
      // Punch transparent holes ONLY through the ink layer so background dots stay intact
      ctx.globalCompositeOperation = 'destination-out';
      ctx.globalAlpha = 1;
      ctx.strokeStyle = '#000000';
      ctx.fillStyle = '#000000';
    } else {
      ctx.globalAlpha = opacity;
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
    }
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (points.length === 1) {
      const p = points[0]!;
      ctx.beginPath();
      ctx.arc(p[0], p[1], size / 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(points[0]![0], points[0]![1]);
    for (let i = 1; i < points.length - 1; i++) {
      const cur = points[i]!;
      const next = points[i + 1]!;
      ctx.quadraticCurveTo(cur[0], cur[1], (cur[0] + next[0]) / 2, (cur[1] + next[1]) / 2);
    }
    const last = points[points.length - 1]!;
    ctx.lineTo(last[0], last[1]);
    ctx.stroke();
    ctx.restore();
  }

  #drawShape(
    ctx: CanvasRenderingContext2D,
    shape: 'arrow' | 'rect' | 'ellipse',
    color: string,
    size: number,
    x1: number,
    y1: number,
    x2: number,
    y2: number
  ): void {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    if (shape === 'rect') {
      ctx.strokeRect(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1), Math.abs(y2 - y1));
    } else if (shape === 'ellipse') {
      ctx.ellipse(
        (x1 + x2) / 2,
        (y1 + y2) / 2,
        Math.max(1, Math.abs(x2 - x1) / 2),
        Math.max(1, Math.abs(y2 - y1) / 2),
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    } else {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const head = Math.max(12, size * 3.5);
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.moveTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
      ctx.lineTo(x2, y2);
      ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
      ctx.stroke();
    }
    ctx.restore();
  }

  #renderCursors(): void {
    const now = Date.now();
    this.#cursorLayer.replaceChildren();
    for (const [id, cur] of this.#remoteCursors.entries()) {
      if (now - cur.updatedAt > 6000) {
        this.#remoteCursors.delete(id);
        continue;
      }
      const el = document.createElement('div');
      el.className = 'remote-cursor';
      el.style.left = `${(cur.x / BOARD_LOGICAL_WIDTH) * 100}%`;
      el.style.top = `${(cur.y / BOARD_LOGICAL_HEIGHT) * 100}%`;

      const dot = document.createElement('span');
      dot.className = 'remote-cursor-dot';
      dot.style.background = cur.authorColor;

      const tag = document.createElement('span');
      tag.className = 'remote-cursor-tag';
      tag.style.background = cur.authorColor;
      tag.textContent = cur.authorName;

      el.append(dot, tag);
      this.#cursorLayer.appendChild(el);
    }
  }

  // ── Replay & Exports ───────────────────────────────────────────────────────

  #syncTimelineUI(): void {
    const total = this.#ops.length;
    const current = this.#replayCount ?? total;
    this.#replayRange.max = String(total);
    this.#replayRange.value = String(current);
    this.#logMeta.textContent =
      this.#replayCount === null ? `${total} ops · live` : `replay ${current} / ${total}`;
  }

  #toggleReplay(): void {
    if (this.#replayTimer !== null) {
      this.#stopReplay();
      return;
    }
    if (this.#ops.length === 0) return;
    this.#replayCount = 0;
    this.#replayPlayBtn.textContent = 'Stop';
    this.#syncTimelineUI();
    this.#scheduleRender();

    this.#replayTimer = setInterval(() => {
      const next = (this.#replayCount ?? 0) + 1;
      if (next >= this.#ops.length) {
        this.#replayCount = null;
        this.#stopReplay();
        this.#syncTimelineUI();
        this.#scheduleRender();
        return;
      }
      this.#replayCount = next;
      this.#syncTimelineUI();
      this.#scheduleRender();
    }, 280);
  }

  #stopReplay(): void {
    if (this.#replayTimer !== null) {
      clearInterval(this.#replayTimer);
      this.#replayTimer = null;
    }
    this.#replayPlayBtn.textContent = 'Replay';
  }

  #downloadSvg(): void {
    const blob = new Blob([this.exportSvg()], { type: 'image/svg+xml' });
    this.#triggerDownload(blob, `blackboard-${this.room}.svg`);
  }

  #downloadJson(): void {
    const blob = new Blob([this.exportJson()], { type: 'application/json' });
    this.#triggerDownload(blob, `blackboard-${this.room}-linear-log.json`);
  }

  #triggerDownload(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  #syncIdentityBadge(): void {
    const dot = this.#peerBadge.querySelector<HTMLSpanElement>('.peer-dot');
    const name = this.#peerBadge.querySelector<HTMLSpanElement>('.peer-name');
    if (dot) dot.style.background = this.authorColor;
    if (name) name.textContent = this.user;
  }

  #syncSkinPalette(): void {
    const palette = this.skin === 'classic-2013' ? CHALK_COLORS : LIGHT_COLORS;
    if (!palette.includes(this.#inkColor)) {
      this.#inkColor = palette[0]!;
    }
    this.#swatchWrap.replaceChildren();
    for (const c of palette) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch';
      btn.style.background = c;
      btn.setAttribute('aria-label', `Color ${c}`);
      btn.classList.toggle('is-active', c === this.#inkColor);
      btn.addEventListener('click', () => {
        this.#inkColor = c;
        this.#swatchWrap.querySelectorAll('.swatch').forEach((s) => s.classList.remove('is-active'));
        btn.classList.add('is-active');
        if (this.#activeTextInput) {
          this.#activeTextInput.style.color = c;
          this.#activeTextInput.focus();
        }
      });
      this.#swatchWrap.appendChild(btn);
    }
  }
}

/**
 * Registers the `<black-board>` custom element under `tagName` if not already defined.
 */
export function registerBlackBoard(tagName = 'black-board'): typeof BlackBoardElement {
  if (typeof customElements !== 'undefined' && !customElements.get(tagName)) {
    customElements.define(tagName, BlackBoardElement);
  }
  return BlackBoardElement;
}

registerBlackBoard();
