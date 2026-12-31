// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vite-plus/test';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { h } from 'preact';
import { useLongPress } from '../../src/app/preview/useLongPress';

const onLong = vi.fn();
const onTap = vi.fn();
let el: HTMLElement;
const root = document.createElement('div');

function Target() {
  const press = useLongPress(onLong);
  return h('button', {
    ...press,
    onClick: (e: Event) => { press.onClick(e); if (!e.defaultPrevented) onTap(); },
  });
}

const fire = (type: string, x = 0, y = 0, button = 0) => {
  const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button });
  el.dispatchEvent(e);
  return e;
};
// jsdom has no PointerEvent; a MouseEvent with the pointer event's name carries the same fields
const down = (x = 0, y = 0, button = 0) => fire('pointerdown', x, y, button);
const move = (x: number, y: number) => fire('pointermove', x, y);

beforeEach(async () => {
  vi.useFakeTimers();
  onLong.mockClear(); onTap.mockClear();
  await act(() => { render(h(Target, {}), root); });
  el = root.querySelector('button')!;
});
afterEach(() => { render(null, root); vi.useRealTimers(); });

describe('useLongPress', () => {
  it('fires after 500 ms and swallows the click that follows', () => {
    down();
    vi.advanceTimersByTime(499);
    expect(onLong).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLong).toHaveBeenCalledTimes(1);
    fire('pointerup');
    expect(fire('click').defaultPrevented).toBe(true);
    expect(onTap).not.toHaveBeenCalled();
  });

  it('short tap stays a tap', () => {
    down();
    vi.advanceTimersByTime(200);
    fire('pointerup');
    fire('click');
    vi.advanceTimersByTime(1000);
    expect(onLong).not.toHaveBeenCalled();
    expect(onTap).toHaveBeenCalledTimes(1);
  });

  it('movement over 10 px cancels, a smaller one does not', () => {
    down(100, 100);
    move(100, 111);
    vi.advanceTimersByTime(600);
    expect(onLong).not.toHaveBeenCalled();
    down(100, 100);
    move(106, 108);
    vi.advanceTimersByTime(600);
    expect(onLong).toHaveBeenCalledTimes(1);
  });

  it('pointercancel (the list scrolls) cancels', () => {
    down();
    fire('pointercancel');
    vi.advanceTimersByTime(600);
    expect(onLong).not.toHaveBeenCalled();
  });

  it('system context menu during the hold counts as the long press; a right click does not', () => {
    down();
    expect(fire('contextmenu').defaultPrevented).toBe(true);
    expect(onLong).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(600);
    expect(onLong).toHaveBeenCalledTimes(1);
    down(0, 0, 2);
    expect(fire('contextmenu').defaultPrevented).toBe(false);
  });
});
