import { PointerEventHandler, RefObject, useCallback, useEffect, useRef } from 'react';

/** Restore page interaction whenever a picker resize ends or its owner closes. */
export const useBoardResize = (
  wrapperRef: RefObject<HTMLElement>,
  rememberSize: (size: { width: string; height: string }) => void
) => {
  const cleanupRef = useRef<() => void>();
  useEffect(() => () => cleanupRef.current?.(), []);

  return useCallback(
    (axis: { x?: boolean; y?: boolean }): PointerEventHandler =>
      (evt) => {
        const wrapper = wrapperRef.current;
        if (!wrapper || evt.button !== 0) return;
        evt.preventDefault();
        cleanupRef.current?.();

        const { clientX, clientY, pointerId } = evt;
        const startWidth = wrapper.offsetWidth;
        const startHeight = wrapper.offsetHeight;
        const { userSelect } = document.body.style;
        document.body.style.userSelect = 'none';

        const move = (event: PointerEvent) => {
          if (event.pointerId !== pointerId) return;
          if (axis.x) wrapper.style.width = `${startWidth + clientX - event.clientX}px`;
          if (axis.y) wrapper.style.height = `${startHeight + clientY - event.clientY}px`;
        };
        const finish = () => cleanupRef.current?.();
        const end = (event: PointerEvent) => {
          if (event.pointerId === pointerId) finish();
        };
        cleanupRef.current = () => {
          cleanupRef.current = undefined;
          document.body.style.userSelect = userSelect;
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', end);
          window.removeEventListener('pointercancel', end);
          window.removeEventListener('blur', finish);
          rememberSize({ width: wrapper.style.width, height: wrapper.style.height });
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', end);
        window.addEventListener('pointercancel', end);
        window.addEventListener('blur', finish);
      },
    [wrapperRef, rememberSize]
  );
};
