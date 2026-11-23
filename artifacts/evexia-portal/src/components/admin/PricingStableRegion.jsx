import { useLayoutEffect, useRef } from 'react';

// Pricing-only geometry reservation. The owner separately gates the authority
// and interaction of retained content; this component supplies no data fallback.
export default function PricingStableRegion({ pending, children, className = '' }) {
  const root = useRef(null), height = useRef(0);
  useLayoutEffect(() => {
    if (pending || !root.current) return undefined;
    const remember = () => { height.current = root.current?.getBoundingClientRect().height || height.current; };
    remember();
    const observer = new ResizeObserver(remember);
    observer.observe(root.current);
    return () => observer.disconnect();
  }, [pending]);
  return <div ref={root} className={`pricing-stable-region ${className}`} aria-busy={pending}
    style={pending && height.current ? { minHeight: height.current } : undefined}>{children}</div>;
}
