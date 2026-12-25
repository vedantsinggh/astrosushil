import { useEffect, useRef, useState, type ReactNode } from 'react';

export default function LazySection({
  children,
  rootMargin = '200px',
}: {
  children: ReactNode;
  rootMargin?: string;
}) {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const [shouldRender, setShouldRender] = useState(false);
  useEffect(() => {
    const element = sentinelRef.current;
    if (!element) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setShouldRender(true);
          observer.disconnect();
        }
      },
      { rootMargin },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [rootMargin]);
  return <div ref={sentinelRef}>{shouldRender ? children : null}</div>;
}
