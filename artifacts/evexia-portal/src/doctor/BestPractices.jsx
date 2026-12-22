import { useEffect, useMemo, useState } from 'react';
import { BookOpen, Check, ExternalLink, FileText, Film, Link2, Search, X } from 'lucide-react';
import { listDoctorBestPractices, markBestPracticeOpened, markBestPracticeComplete, readDoctorBestPracticeFile } from '../services/bestPractices.js';
import '../pages/admin/bestPractices.css';

const LABELS = { faq: 'FAQ', video_link: 'Provider video', video_upload: 'Uploaded video', pdf: 'PDF resource' };
const dateLabel = (value) => value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const Status = ({ status }) => <span className={`bp-status bp-status--${status}`}>{status.replace('_', ' ')}</span>;

function MaterialViewer({ item, onClose, onProgress }) {
  const [fileState, setFileState] = useState({ status: item.attachmentId ? 'loading' : 'ready', url: '', error: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!item.attachmentId) return undefined;
    const ctrl = new AbortController();
    let objectUrl = '';
    setFileState({ status: 'loading', url: '', error: '' });
    readDoctorBestPracticeFile(item.revisionId, ctrl.signal).then((blob) => {
      if (ctrl.signal.aborted) return;
      objectUrl = URL.createObjectURL(blob);
      setFileState({ status: 'ready', url: objectUrl, error: '' });
    }).catch((e) => { if (!ctrl.signal.aborted) setFileState({ status: 'error', url: '', error: e.message || 'Private file could not be opened.' }); });
    return () => { ctrl.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [item.revisionId, item.attachmentId]);
  async function complete() {
    if (busy || item.status === 'complete') return;
    setBusy(true); setError('');
    try { const result = await markBestPracticeComplete(item.revisionId); onProgress(item.revisionId, result); }
    catch (e) { setError(e.message || 'Completion could not be confirmed.'); }
    finally { setBusy(false); }
  }
  return <div className="bp-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <section className="bp-dialog bp-viewer" role="dialog" aria-modal="true" aria-labelledby="bp-viewer-title">
      <header><div><span className="bp-kicker">{LABELS[item.kind] || 'Best Practice'}</span><h2 id="bp-viewer-title">{item.title}</h2></div><button type="button" className="bp-close" onClick={onClose} aria-label="Close material"><X size={19} /></button></header>
      <div className="bp-viewer-content">
        {item.kind === 'faq' && <div className="bp-prose">{item.body}</div>}
        {item.kind === 'video_link' && item.embedUrl && <div className="bp-embed"><iframe title={item.title} src={item.embedUrl} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" /></div>}
        {item.kind === 'video_link' && !item.embedUrl && item.videoUrl && <a className="bp-external" href={item.videoUrl} target="_blank" rel="noopener noreferrer"><ExternalLink size={17} /> Open trusted provider video</a>}
        {item.attachmentId && fileState.status === 'loading' && <div className="bp-file-loading"><i /><i /><i /></div>}
        {item.attachmentId && fileState.status === 'error' && <p className="bp-error" role="alert">{fileState.error}</p>}
        {item.attachmentId && fileState.status === 'ready' && item.kind === 'pdf' && <><iframe className="bp-pdf-frame" title={item.title} src={fileState.url} /><div className="bp-file-fallback"><a href={fileState.url} target="_blank" rel="noopener noreferrer">Open PDF in a new tab</a><a href={fileState.url} download={item.attachmentName || `${item.title}.pdf`}>Download PDF</a></div></>}
        {item.attachmentId && fileState.status === 'ready' && item.kind === 'video_upload' && <><video className="bp-video" controls preload="metadata" src={fileState.url}>Video playback is not supported by this browser. Use the open or download links below.</video><div className="bp-file-fallback"><a href={fileState.url} target="_blank" rel="noopener noreferrer">Open video in a new tab</a><a href={fileState.url} download={item.attachmentName || `${item.title}.mp4`}>Download video</a></div></>}
      </div>
      <footer className="bp-viewer-footer"><span><Status status={item.status} />{item.openedAt && <small>Opened {dateLabel(item.openedAt)}</small>}</span>{error && <small className="bp-error" role="alert">{error}</small>}{item.status === 'complete' ? <span className="bp-complete"><Check size={16} /> Completed</span> : <button type="button" className="admin-button" disabled={busy} onClick={() => void complete()}>{busy ? 'Saving…' : 'Mark complete'}</button>}</footer>
    </section>
  </div>;
}

export default function DoctorBestPractices() {
  const [state, setState] = useState({ status: 'loading', items: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(null);
  const [opening, setOpening] = useState('');
  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    listDoctorBestPractices(ctrl.signal).then((data) => { if (!ctrl.signal.aborted) setState({ status: 'ready', items: data.items || [], error: '' }); })
      .catch((e) => { if (!ctrl.signal.aborted) setState({ status: 'error', items: [], error: e.message || 'Best Practices could not be loaded.' }); });
    return () => ctrl.abort();
  }, [attempt]);
  const items = useMemo(() => state.items.filter((item) => `${item.title} ${item.body || ''}`.toLowerCase().includes(query.trim().toLowerCase())), [state.items, query]);
  async function open(item) {
    if (opening) return;
    setOpening(item.revisionId);
    try {
      const progress = item.status === 'not_opened' ? await markBestPracticeOpened(item.revisionId) : null;
      const openedItem = { ...item, ...(progress || {}), status: progress?.status || (item.status === 'not_opened' ? 'opened' : item.status) };
      setState((s) => ({ ...s, items: s.items.map((row) => row.revisionId === item.revisionId ? openedItem : row) }));
      setSelected(openedItem);
    } catch (e) { setState((s) => ({ ...s, error: e.message || 'Material could not be opened.' })); }
    finally { setOpening(''); }
  }
  function updateProgress(revisionId, progress) {
    setState((s) => ({ ...s, items: s.items.map((row) => row.revisionId === revisionId ? { ...row, ...progress, status: progress?.status || 'complete' } : row) }));
    setSelected((current) => current?.revisionId === revisionId ? { ...current, ...progress, status: progress?.status || 'complete' } : current);
  }
  const completeCount = state.items.filter((x) => x.status === 'complete').length;
  return <div className="bp-page bp-doctor">
    <div className="bp-page-head"><div><p className="bp-kicker">Learning library</p><h1>Best Practices</h1><p>Current guidance for your practice.</p></div></div>
    <section className="bp-doctor-summary"><div><span className="bp-summary-mark"><BookOpen size={20} /></span><span><strong>{state.status === 'ready' ? state.items.length : '—'}</strong><small>Available materials</small></span></div><span className="bp-progress"><span style={{ width: state.items.length ? `${(completeCount / state.items.length) * 100}%` : '0%' }} /></span><small>{completeCount} of {state.items.length} completed</small></section>
    {state.error && <div className="bp-alert" role="alert">{state.error}<button type="button" onClick={() => setAttempt((n) => n + 1)}>Retry</button></div>}
    <section className="bp-library bp-doctor-library">
      <div className="bp-toolbar"><label className="bp-search"><Search size={16} /><input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search Best Practices" placeholder="Search materials" /></label><span className="bp-result-count">{state.items.length} items</span></div>
      {state.status === 'loading' ? <div className="bp-skeletons"><i /><i /><i /></div> : state.status === 'error' ? <div className="bp-state">Your library could not be verified. Retry to load authorized materials.</div> : !items.length ? <div className="bp-empty"><span className="bp-empty-icon"><BookOpen size={22} /></span><strong>{state.items.length ? 'No matching material' : 'Your library is clear'}</strong><span>{state.items.length ? 'Try a different search.' : 'Published guidance assigned to you will appear here.'}</span></div> :
        <div className="bp-doctor-list">{items.map((item) => <article key={item.revisionId} className="bp-doctor-item">
          <span className="bp-item-icon">{item.kind === 'faq' ? <BookOpen /> : item.kind === 'pdf' ? <FileText /> : item.kind === 'video_upload' ? <Film /> : <Link2 />}</span>
          <div className="bp-item-main"><div className="bp-item-title"><h2>{item.title}</h2><Status status={item.status} /></div><div className="bp-item-meta"><span>{LABELS[item.kind] || 'Resource'}</span>{item.updatedAt && <><i /><span>Updated {dateLabel(item.updatedAt)}</span></>}</div>{item.body && <p>{item.body.slice(0, 145)}{item.body.length > 145 ? '…' : ''}</p>}</div>
          <button type="button" className="admin-button admin-button--secondary bp-open-button" disabled={opening === item.revisionId} onClick={() => void open(item)}>{opening === item.revisionId ? 'Opening…' : 'Open'}</button>
        </article>)}</div>}
    </section>
    {selected && <MaterialViewer key={selected.revisionId} item={selected} onClose={() => setSelected(null)} onProgress={updateProgress} />}
  </div>;
}
