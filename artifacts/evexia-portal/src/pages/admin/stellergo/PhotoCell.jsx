import { useEffect, useRef, useState } from 'react';
import { getPhoto } from '../../../services/stellergoTemplates.js';

// Authenticated Blob URL only; revoked on change/unmount.
export function useBlobPhoto(templateId, photoId) {
  const [state, setState] = useState({ url: '', error: '', loading: false });
  const [nonce, setNonce] = useState(0);
  useEffect(() => {
    if (!photoId) { setState({ url: '', error: '', loading: false }); return undefined; }
    const controller = new AbortController();
    let url = '';
    setState((s) => ({ ...s, loading: true, error: '' }));
    getPhoto(templateId, photoId, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(blob);
        setState({ url, error: '', loading: false });
      })
      .catch((e) => { if (!controller.signal.aborted) setState({ url: '', error: e.message || 'Photograph could not be loaded.', loading: false }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [templateId, photoId, nonce]);
  return { ...state, retry: () => setNonce((n) => n + 1) };
}

export default function PhotoCell({ templateId, row, serial, pending, error, onUpload, disabled }) {
  const photo = useBlobPhoto(templateId, row.photo_id);
  const inputRef = useRef(null);
  return (
    <div className="stg-photo">
      <div className="stg-photo__frame" aria-busy={photo.loading || pending || undefined}>
        {photo.url ? <img src={photo.url} alt={`Row ${serial} photograph`} data-testid={`img-row-photo-${row.id}`} />
          : photo.loading ? <div className="stg-skel" style={{ width: '80%' }} />
          : photo.error ? <span role="alert">{photo.error}</span>
          : <span>No photograph</span>}
      </div>
      {photo.error && <button type="button" className="admin-button admin-button--secondary" onClick={photo.retry}>Reload photo</button>}
      <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" tabIndex={-1} aria-hidden="true"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onUpload(f); }} />
      <button type="button" className="admin-button admin-button--secondary" disabled={disabled || pending} onClick={() => inputRef.current?.click()}
        aria-invalid={!!error || undefined} data-testid={`button-upload-photo-${row.id}`}>
        {pending ? 'Uploading…' : row.photo_id ? 'Replace photo' : 'Upload photo'}
      </button>
      {pending && <span className="stg-meta" role="status">Previous photo kept until verified.</span>}
      {error && <span className="stg-err" role="alert">{error}</span>}
    </div>
  );
}
