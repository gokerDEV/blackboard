<a href="https://goker.dev">
  <img align="right" src="https://raw.githubusercontent.com/gokerDEV/blackboard/master/assets/logo-animation.svg" width="44" alt="goker" />
</a>

[![License: MIT](https://img.shields.io/badge/license-MIT-111113.svg)](./LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-111113.svg)](#)
[![Registry: ui.goker.dev](https://img.shields.io/badge/registry-ui.goker.dev-111113.svg)](https://ui.goker.dev)
[![Series: The Return of the Living Dead](https://img.shields.io/badge/series-living%20dead-111113.svg)](https://goker.me/the-return-of-the-living-dead)

# blackboard

Zero-dependency real-time collaborative meeting whiteboard (`<black-board>` Web Component + deterministic **linear append-only operation log** + `BroadcastChannel` / `WebSocket` sync + copy-paste React components for **coss ui**, **shadcn/ui**, and **React Spectrum 2**) — resurrected from a 2013 HTML5 Canvas chalkboard.

**[Live 2-User Split-Screen Collaborative Demo →](https://gokerdev.github.io/blackboard/)**

---

## Built for Remote Meetings & Pair Drawing

- **Simultaneous multi-user drawing:** 2+ remote participants draw at the exact same time with live streaming strokes and floating named cursors.
- **Deterministic linear operation log:** Every stroke, shape, chalk text note, undo, redo, and clear is recorded as a compact linear sequence — making conflict-free merges, JSON session storage, and **time-travel replay scrubbing** effortless.
- **Per-author Undo / Redo:** Pressing Undo only removes *your* last stroke without touching your partner's concurrent drawing.
- **Meeting tools:** Smooth Bézier Pen, Highlighter, Arrow, Rect, Chalk Text, fading **Laser Pointer**, Eraser, plus crisp vector **SVG** & **JSON Log** export.
- **Pluggable transport + included Bun relay:** Works instantly across tabs via `BroadcastChannel`, across the internet via `WebSocketSyncAdapter` + included [`server/relay.ts`](./server/relay.ts), or over any custom WebRTC/Realtime transport.

---

## 4 Ecosystems, One Clean Philosophy

| Ecosystem | Format | Install / Copy-Paste |
| :--- | :--- | :--- |
| **Native JS / HTML** (`index.html`) | ESM Linear Log Engine + `<black-board>` | `bun add @goker/blackboard` or `bunx jsr add @goker/blackboard` |
| **coss ui** (`coss.html`) | Base UI + Tailwind CSS (2 files) | `bunx shadcn@latest add https://ui.goker.dev/r/coss/blackboard.json` |
| **shadcn/ui** (`shadcn.html`) | Base UI + Tailwind CSS (2 files) | `bunx shadcn@latest add https://ui.goker.dev/r/shadcn/blackboard.json` |
| **React Spectrum 2** (`spectrum.html`) | `@react-spectrum/s2` (2 files) | Copy `registry/shared/use-blackboard.ts` + `registry/spectrum/blackboard.tsx` |

---

## Quick Start

```html
<script type="module" src="https://unpkg.com/@goker/blackboard/dist/element.js"></script>

<!-- Instant cross-tab collaborative board -->
<black-board room="standup-42" user="Alice" color="#38bdf8" skin="classic-2013"></black-board>

<!-- Remote collaborative board via WebSocket relay -->
<black-board
  room="standup-42"
  user="Bob"
  color="#f97316"
  ws-url="wss://your-host.example.com/rooms/standup-42"
></black-board>
```

```bash
# Start the included zero-dependency Bun WebSocket relay server
bun run relay
```

---

## Bundle Size (Transparent Numbers)

| Artifact | Raw (Minified) | Gzip | Brotli |
| :--- | :---: | :---: | :---: |
| `dist/blackboard.js` (Core Linear Log + Sync ESM) | **6.85 KB** | **2.58 KB** | **2.27 KB** |
| `dist/blackboard.iife.js` (Script tag) | **7.42 KB** | **2.87 KB** | **2.55 KB** |
| `dist/element.js` (`<black-board>` Collaborative Web Component) | **26.97 KB** | **8.56 KB** | **7.53 KB** |

---

## Legacy 2013 Archive

The original 2013 Chrome / Zepto / Farbtastic chalkboard (`v3.0.0`) is preserved intact in the [`legacy-2013`](https://github.com/gokerDEV/blackboard/tree/legacy-2013) branch and [`v3.0.0-legacy`](https://github.com/gokerDEV/blackboard/releases/tag/v3.0.0-legacy) git tag.

---

This is part of my ["The Return of the Living Dead"](https://goker.me/the-return-of-the-living-dead) project — returning 10+ year-old projects back to life with vibecoding (Gemini).

If you love free and open source software, [support me on GitHub](https://github.com/sponsors/gokerDEV).

---
<p>
  <a href="https://goker.dev">
    <img src="https://raw.githubusercontent.com/gokerDEV/blackboard/master/assets/logo.svg" height="28" alt="goker" align="right" />
  </a>
</p>
