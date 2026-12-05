import { useEffect, useRef, useState } from 'react';
import { getAllergenPhoto, getPhoto } from '../../../services/stellergoTemplates.js';

// Authenticated Blob URL only; revoked on change/unmount. `key` identifies the source.
export function useProtectedImage(key, load) {
  const [state, setState] = useState({ url: '', error: '', loading: false });
  const [nonce, setNonce] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (!key) { setState({ url: '', error: '', loading: false }); return undefined; }
    const controller = new AbortController();
    let url = '';
    setState((s) => ({ ...s, loading: true, error: '' }));
    loadRef.current(controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setState({ url, error: '', loading: false });
      })
      .catch((e) => { if (!controller.signal.aborted) setState({ url: '', error: e.message || 'Photograph could not be loaded.', loading: false }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [key, nonce]);
  return { ...state, retry: () => setNonce((n) => n + 1) };
}

/** Frozen template snapshot photo (optionally a specific saved version). */
export function useBlobPhoto(templateId, photoId, version) {
  return useProtectedImage(photoId ? `t:${templateId}:${photoId}:${version || ''}` : '', (signal) => getPhoto(templateId, photoId, signal, version));
}
/** Current library photo (separate authorization). */
export function useLibraryPhoto(allergenId, photoId) {
  return useProtectedImage(photoId ? `a:${allergenId}:${photoId}` : '', (signal) => getAllergenPhoto(allergenId, photoId, signal));
}

export function PhotoFrame({ photo, alt, testId, empty = 'No photograph' }) {
  return (
    <div className="stg-photo">
      <div className="stg-photo__frame" aria-busy={photo.loading || undefined}>
        {photo.url ? <img src={photo.url} alt={alt} data-testid={testId} />
          : photo.loading ? <div className="stg-skel" style={{ width: '80%' }} />
          : photo.error ? <span role="alert">{photo.error}</span>
          : <span>{empty}</span>}
      </div>
      {photo.error && <button type="button" className="admin-button admin-button--secondary" onClick={photo.retry}>Reload photo</button>}
    </div>
  );
}

/** Template row photo: snapshot rows read the frozen template asset; refreshed/added rows read the library. */
export default function PhotoCell({ templateId, version, row, serial }) {
  const snap = useBlobPhoto(row.source === 'snapshot' ? templateId : '', row.source === 'snapshot' ? row.photo_id : null, version);
  const lib = useLibraryPhoto(row.id, row.source === 'library' ? row.photo_id : null);
  return <PhotoFrame photo={row.source === 'snapshot' ? snap : lib} alt={`Row ${serial} photograph`} testId={`img-row-photo-${row.id}`}
    empty={row.photo_id ? 'No photograph' : 'No verified photograph in library'} />;
}
