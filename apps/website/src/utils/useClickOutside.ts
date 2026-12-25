import { useEffect, type RefObject } from 'react';

export default function useClickOutside(
  refs: readonly RefObject<HTMLElement | null>[],
  handler: () => void,
  active = true,
): void {
  useEffect(() => {
    if (!active) return;
    const listener = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!refs.some((ref) => ref.current && target && ref.current.contains(target))) handler();
    };
    document.addEventListener('mousedown', listener);
    return () => document.removeEventListener('mousedown', listener);
  }, [refs, handler, active]);
}
