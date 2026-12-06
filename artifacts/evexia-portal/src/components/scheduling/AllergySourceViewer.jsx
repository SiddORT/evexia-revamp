import { useEffect, useRef } from 'react';
import { renderPrivateDocument } from '../immunotherapy/privateDocument.js';

// Reuse the existing bounded, local, pixel-only renderer rather than relying
// on browser PDF plugins (which are disabled by an empty iframe sandbox).
export default function AllergySourceViewer({ blob }) {
  const host = useRef(null);
  useEffect(() => {
    if (!blob || !host.current) return undefined;
    return renderPrivateDocument(host.current, blob, 'pdf', () => {}, 'Private allergy source report');
  }, [blob]);
  return <div className="allergy-source-viewer" ref={host} data-testid="allergy-source-viewer" />;
}
