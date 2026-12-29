import '../src/element.js';
import type { BlackBoardElement } from '../src/element.js';
import type { BoardOperation, BoardSkin } from '../src/types.js';

const SUN_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`;
const MOON_ICON = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"/></svg>`;

function initThemeToggle(): void {
  const root = document.documentElement;
  const btn = document.getElementById('theme-toggle');
  const saved = localStorage.getItem('goker-ui-theme');
  if (saved === 'dark' || saved === 'light') {
    root.setAttribute('data-theme', saved);
  }
  const isDark = () => {
    const explicit = root.getAttribute('data-theme');
    if (explicit) return explicit === 'dark';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  };
  const sync = () => {
    if (!btn) return;
    const dark = isDark();
    btn.innerHTML = dark ? SUN_ICON : MOON_ICON;
    btn.setAttribute('aria-label', dark ? 'Switch to light theme' : 'Switch to dark theme');
  };
  sync();
  btn?.addEventListener('click', () => {
    const next = isDark() ? 'light' : 'dark';
    root.setAttribute('data-theme', next);
    localStorage.setItem('goker-ui-theme', next);
    sync();
  });
}

function initFooterEyes(): void {
  const logo = document.querySelector<SVGSVGElement>('.goker-logo');
  if (!logo) return;
  const left = logo.querySelector<SVGCircleElement>('[data-pupil="left"]');
  const right = logo.querySelector<SVGCircleElement>('[data-pupil="right"]');
  if (!left || !right) return;
  window.addEventListener(
    'mousemove',
    (e) => {
      const rect = logo.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.25;
      const cy = rect.top + rect.height * 0.35;
      const angle = Math.atan2(e.clientY - cy, e.clientX - cx);
      const dist = Math.min(18, Math.hypot(e.clientX - cx, e.clientY - cy) / 24);
      const tx = Math.cos(angle) * dist;
      const ty = Math.sin(angle) * dist;
      left.style.transform = `translate(${tx}px, ${ty}px)`;
      right.style.transform = `translate(${tx}px, ${ty}px)`;
    },
    { passive: true }
  );
}

const SEED_OPS: BoardOperation[] = [
  {
    id: 'seed-1',
    seq: 1,
    ts: 1700000001000,
    authorId: 'alice',
    authorName: 'Alice',
    authorColor: '#38bdf8',
    type: 'shape',
    shape: 'rect',
    color: '#38bdf8',
    size: 4,
    x1: 90,
    y1: 160,
    x2: 330,
    y2: 340,
  },
  {
    id: 'seed-2',
    seq: 2,
    ts: 1700000002000,
    authorId: 'alice',
    authorName: 'Alice',
    authorColor: '#38bdf8',
    type: 'text',
    x: 138,
    y: 260,
    text: 'Client A',
    color: '#f4f4f5',
    fontSize: 30,
  },
  {
    id: 'seed-3',
    seq: 3,
    ts: 1700000003000,
    authorId: 'bob',
    authorName: 'Bob',
    authorColor: '#f97316',
    type: 'shape',
    shape: 'arrow',
    color: '#facc15',
    size: 4,
    x1: 350,
    y1: 250,
    x2: 615,
    y2: 250,
  },
  {
    id: 'seed-4',
    seq: 4,
    ts: 1700000004000,
    authorId: 'bob',
    authorName: 'Bob',
    authorColor: '#f97316',
    type: 'shape',
    shape: 'rect',
    color: '#f97316',
    size: 4,
    x1: 640,
    y1: 160,
    x2: 890,
    y2: 340,
  },
  {
    id: 'seed-5',
    seq: 5,
    ts: 1700000005000,
    authorId: 'bob',
    authorName: 'Bob',
    authorColor: '#f97316',
    type: 'text',
    x: 695,
    y: 260,
    text: 'Client B',
    color: '#f4f4f5',
    fontSize: 30,
  },
  {
    id: 'seed-6',
    seq: 6,
    ts: 1700000006000,
    authorId: 'alice',
    authorName: 'Alice',
    authorColor: '#38bdf8',
    type: 'text',
    x: 372,
    y: 215,
    text: 'Linear Log Sync',
    color: '#22c55e',
    fontSize: 24,
  },
];

function initCollaborativeDemo(): void {
  const boardA = document.getElementById('board-alice') as BlackBoardElement | null;
  const boardB = document.getElementById('board-bob') as BlackBoardElement | null;
  const logOut = document.getElementById('linear-log-out');
  const logCount = document.getElementById('linear-log-count');
  const skinBtns = Array.from(document.querySelectorAll<HTMLButtonElement>('.theme-btn[data-skin]'));

  if (!boardA) return;

  // Load initial architecture diagram so visitors can immediately scrub Replay or draw on top
  boardA.loadLinearLog(SEED_OPS);
  boardB?.loadLinearLog(SEED_OPS);

  const renderLogPreview = () => {
    const ops = boardA.getLinearLog();
    if (logCount) logCount.textContent = `${ops.length} linear operations`;
    if (logOut) {
      const compact = ops
        .slice(-6)
        .map((op) => `#${op.seq} [${op.authorName}] ${op.type}${op.type === 'stroke' ? ` (${op.points.length} pts)` : op.type === 'shape' ? ` (${op.shape})` : op.type === 'text' ? ` ("${op.text}")` : ''}`)
        .join('\n');
      logOut.textContent = compact || 'Draw on either board to append linear operations…';
    }
  };

  renderLogPreview();
  boardA.addEventListener('bb:op', renderLogPreview);
  boardB?.addEventListener('bb:op', () => setTimeout(renderLogPreview, 20));

  skinBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const skin = btn.dataset.skin as BoardSkin | undefined;
      if (!skin) return;
      boardA.skin = skin;
      if (boardB) boardB.skin = skin;
      skinBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.skin === skin));
    });
  });
}

function initCodePanels(): void {
  document.querySelectorAll<HTMLElement>('[data-code-panel]').forEach((panel) => {
    const tabs = Array.from(panel.querySelectorAll<HTMLButtonElement>('[data-tab]'));
    const bodies = Array.from(panel.querySelectorAll<HTMLElement>('[data-panel]'));
    const copyBtn = panel.querySelector<HTMLButtonElement>('[data-copy]');

    const select = (id: string) => {
      tabs.forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === id)));
      bodies.forEach((b) => {
        b.hidden = b.dataset.panel !== id;
      });
    };
    tabs.forEach((t) => t.addEventListener('click', () => t.dataset.tab && select(t.dataset.tab)));
    copyBtn?.addEventListener('click', async () => {
      const visible = bodies.find((b) => !b.hidden);
      try {
        await navigator.clipboard.writeText(visible?.textContent ?? '');
        copyBtn.textContent = 'Copied';
        setTimeout(() => {
          copyBtn.textContent = 'Copy';
        }, 1500);
      } catch {
        copyBtn.textContent = 'Failed';
      }
    });
  });
}

async function hydrateRegistryCode(): Promise<void> {
  const eco = document.body.dataset.eco;
  if (!eco || eco === 'native') return;
  try {
    const res = await fetch(`./r/${eco}/blackboard.json`);
    if (!res.ok) return;
    const item = (await res.json()) as { files?: Array<{ path: string; content: string }> };
    const hook = item.files?.find((f) => f.path.includes('use-blackboard'));
    const comp = item.files?.find((f) => f.path.includes('blackboard.tsx'));
    const hookEl = document.querySelector<HTMLElement>('[data-panel="hook"] code');
    const compEl = document.querySelector<HTMLElement>('[data-panel="component"] code');
    if (hook && hookEl) hookEl.textContent = hook.content;
    if (comp && compEl) compEl.textContent = comp.content;
  } catch {
    // Fallback
  }
}

initThemeToggle();
initFooterEyes();
initCollaborativeDemo();
initCodePanels();
void hydrateRegistryCode();
