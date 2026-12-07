import { useLayoutEffect, useRef, useState } from 'react';

/** Fit the complete naturally sized design, including photos and contact footer.
 * Content, image loads and container resizing all update the same measurement.
 */
export default function StoryMiniature({ children }) {
  const host = useRef(null);
  const document = useRef(null);
  const [fit, setFit] = useState({ scale: 0, height: 0 });
  useLayoutEffect(() => {
    const measure = () => {
      const width = host.current?.clientWidth || 0;
      const height = document.current?.offsetHeight || 0;
      if (!width || !height) return;
      const scale = Math.min(width / 640, 220 / height);
      setFit((old) => old.scale === scale && old.height === height * scale ? old : { scale, height: height * scale });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(host.current); observer.observe(document.current);
    measure();
    return () => observer.disconnect();
  }, []);
  return <div ref={host} className="sty-miniature" style={{ height: fit.height }} aria-hidden="true" inert>
    <div ref={document} className="sty-miniature__document" style={{ transform: `translateX(-50%) scale(${fit.scale})` }}>{children}</div>
  </div>;
}
