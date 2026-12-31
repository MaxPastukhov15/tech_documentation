import { useEffect, useRef } from 'preact/hooks';

const SLOP_PX = 10;

/** Handlers for an element that is tapped as usual but does something else when held. */
export function useLongPress(onLong: () => void, ms = 500) {
  const state = useRef({ timer: undefined as ReturnType<typeof setTimeout> | undefined, x: 0, y: 0, fired: false });
  const action = useRef(onLong);
  action.current = onLong;

  const cancel = () => {
    clearTimeout(state.current.timer);
    state.current.timer = undefined;
  };
  const fire = () => {
    cancel();
    state.current.fired = true;
    action.current();
  };
  useEffect(() => cancel, []);

  return {
    onPointerDown(e: PointerEvent) {
      cancel();
      state.current.fired = false;
      if (e.button > 0) return;
      state.current.x = e.clientX;
      state.current.y = e.clientY;
      state.current.timer = setTimeout(fire, ms);
    },
    onPointerMove(e: PointerEvent) {
      const s = state.current;
      if (s.timer !== undefined && Math.hypot(e.clientX - s.x, e.clientY - s.y) > SLOP_PX) cancel();
    },
    onPointerUp: cancel,
    onPointerCancel: cancel,
    onPointerLeave: cancel,
    /** Android reports a long touch as a context menu, possibly before the timer. */
    onContextMenu(e: Event) {
      if (state.current.timer === undefined && !state.current.fired) return;
      e.preventDefault();
      if (!state.current.fired) fire();
    },
    /** The click that ends a long press must not follow the link. */
    onClick(e: Event) {
      if (!state.current.fired) return;
      state.current.fired = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}
