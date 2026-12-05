import { useEffect, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { savedImage } from './spotlightApi.js';

// Authorized private image read for an attached image only. Object URLs are
// revoked on unmount; nothing is persisted.
export default function SavedImage({ testimonialId, imageId, label }) {
  const [state, setState] = useState({ url: '', error: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!imageId) return undefined;
    const ctrl = new AbortController();
    let url = '';
    setState({ url: '', error: false });
    savedImage(testimonialId, imageId, ctrl.signal).then((blob) => {
      if (ctrl.signal.aborted) return;
      url = URL.createObjectURL(blob); setState({ url, error: false });
    }).catch((e) => { if (!ctrl.signal.aborted && e?.name !== 'AbortError') setState({ url: '', error: true }); });
    return () => { ctrl.abort(); if (url) URL.revokeObjectURL(url); };
  }, [testimonialId, imageId, attempt]);
  return <figure className="spot-img" data-testid={`img-${label.toLowerCase()}-${testimonialId}`}>
    {!imageId ? <div className="spot-img__empty"><ImageOff size={18} aria-hidden="true" /><span>No image</span></div>
      : state.url ? <img src={state.url} alt={`${label} image for this testimonial`} />
      : state.error ? <button type="button" className="spot-img__empty" onClick={() => setAttempt((n) => n + 1)}>Image unavailable. Retry</button>
      : <div className="spot-img__empty spot-shimmer" role="status" aria-label={`Loading ${label} image`} />}
    <figcaption>{label}</figcaption>
  </figure>;
}
