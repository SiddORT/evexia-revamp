import { useEffect, useState } from 'react';

// True only until a view has first shown its content and the entrance has
// finished, so refreshes, filters and tab returns never replay the motion.
export default function useDashboardEntrance(ready, view = 'page') {
  const [done, setDone] = useState(() => new Set());
  const entering = !done.has(view);
  useEffect(() => {
    if (!ready || !entering) return undefined;
    const timer = window.setTimeout(() => setDone((seen) => new Set(seen).add(view)), 900);
    return () => window.clearTimeout(timer);
  }, [ready, entering, view]);
  return entering;
}
