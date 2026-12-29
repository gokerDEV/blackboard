import { afterEach, describe, expect, it } from 'bun:test';
import { BlackBoardElement, registerBlackBoard } from '../src/element.js';
import { InMemoryRoomHub } from '../src/sync.js';

registerBlackBoard();

afterEach(() => {
  document.body.innerHTML = '';
});

describe('2-user simultaneous real-time collaboration via <black-board>', () => {
  it('syncs linear operations and late-joiner snapshots between Alice and Bob in real time', () => {
    const hub = new InMemoryRoomHub();

    const boardA = document.createElement('black-board') as BlackBoardElement;
    boardA.setAttribute('room', 'standup-1');
    boardA.setAttribute('user', 'Alice');
    boardA.setAttribute('author-id', 'alice');
    boardA.setAttribute('color', '#38bdf8');
    document.body.appendChild(boardA);
    boardA.setSyncAdapter(hub.createPeer());

    const boardB = document.createElement('black-board') as BlackBoardElement;
    boardB.setAttribute('room', 'standup-1');
    boardB.setAttribute('user', 'Bob');
    boardB.setAttribute('author-id', 'bob');
    boardB.setAttribute('color', '#f97316');
    document.body.appendChild(boardB);
    boardB.setSyncAdapter(hub.createPeer());

    // Simulate Alice loading a stroke and clearing via linear log sync
    boardA.loadLinearLog([
      {
        id: 'alice-stroke-1',
        seq: 1,
        ts: 1000,
        authorId: 'alice',
        authorName: 'Alice',
        authorColor: '#38bdf8',
        type: 'stroke',
        tool: 'pen',
        color: '#ffffff',
        size: 4,
        opacity: 1,
        points: [[10, 20], [120, 80]],
      },
    ]);

    // Late joiner Charlie connects to the same room and automatically receives Alice's linear log!
    const boardC = document.createElement('black-board') as BlackBoardElement;
    boardC.setAttribute('room', 'standup-1');
    boardC.setAttribute('user', 'Charlie');
    boardC.setAttribute('author-id', 'charlie');
    document.body.appendChild(boardC);
    boardC.setSyncAdapter(hub.createPeer());

    expect(boardC.getLinearLog().map((o) => o.id)).toEqual(['alice-stroke-1']);

    // Board A clears -> syncs to both B and C!
    boardA.clear();
    expect(boardA.getLinearLog().length).toBe(2);
    expect(boardB.getLinearLog().some((o) => o.type === 'clear')).toBe(true);
    expect(boardC.getLinearLog().length).toBe(2);
    expect(boardC.exportSvg()).toContain('<svg');
  });

  it('spawns a writable text input with font & size controls and commits a TextBoardOp on Enter', () => {
    const board = document.createElement('black-board') as BlackBoardElement;
    board.setAttribute('room', 'text-test');
    board.setAttribute('user', 'Alice');
    document.body.appendChild(board);

    const root = board.shadowRoot!;
    const textBtn = root.querySelector<HTMLButtonElement>('[data-tool="text"]')!;
    const fontSelect = root.querySelector<HTMLSelectElement>('.font-select')!;
    const sizeInput = root.querySelector<HTMLInputElement>('.size-input')!;
    const stage = root.querySelector<HTMLDivElement>('.stage')!;

    // Switching to text tool reveals font picker and switches size slider to text scale (16..72)
    textBtn.click();
    expect(fontSelect.hidden).toBe(false);
    expect(sizeInput.min).toBe('16');

    fontSelect.value = 'Georgia';
    fontSelect.dispatchEvent(new Event('change'));
    sizeInput.value = '44';
    sizeInput.dispatchEvent(new Event('input'));

    stage.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: 100, clientY: 100, bubbles: true }));
    const floatInput = root.querySelector<HTMLInputElement>('.text-input-float');
    expect(floatInput).not.toBeNull();

    floatInput!.value = 'Chalk note';
    floatInput!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));

    const ops = board.getLinearLog();
    expect(ops.length).toBe(1);
    const op = ops[0]!;
    expect(op.type).toBe('text');
    if (op.type === 'text') {
      expect(op.text).toBe('Chalk note');
      expect(op.fontSize).toBe(44);
      expect(op.fontFamily).toBe('Georgia');
    }
    expect(board.exportSvg()).toContain('Georgia');
  });
});
