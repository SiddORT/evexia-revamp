import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Activity, Archive, BookOpen, Check, FileText, History, Pencil, Plus, Search, Upload, X } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { bestPracticeActivity, createBestPractice, updateBestPractice, archiveBestPractice, listAdminBestPractices, listBestPracticeDoctorChoices, bestPracticeHistory, readBestPracticeRevisionFile, uploadBestPracticeFile, readAdminBestPracticeThumbnail } from '../../services/bestPractices.js';
import { KindFilter, MaterialMedia, countLabel, filterNoun, matchesKindFilter, useThumbnails } from '../../components/bestPractices/MaterialCards.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import '../../poActivityDrawer.css';
import '../../components/orders/orderCountSummary.css';
import './bestPractices.css';

const KINDS = [
  ['faq', 'FAQ'], ['video_link', 'Provider video link'],
  ['video_upload', 'Uploaded video'], ['pdf', 'PDF resource'],
];
const kindName = (kind) => KINDS.find(([key]) => key === kind)?.[1] || 'Resource';
const dateLabel = (value) => value ? new Date(value).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '—';
const timestampLabel = (value) => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—';

function Skeletons() {
  return <div className="bp-skeletons" aria-label="Loading Best Practices"><i /><i /><i /></div>;
}

function AudiencePicker({ all, setAll, selected, setSelected }) {
  const [query, setQuery] = useState('');
  const [choices, setChoices] = useState([]);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [choiceError, setChoiceError] = useState('');
  const queryRef = useRef(query);
  queryRef.current = query;
  useEffect(() => {
    setChoices([]); setOffset(0); setTotal(0); setChoiceError('');
    if (all || !query.trim()) { setLoading(false); return undefined; }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await listBestPracticeDoctorChoices(query.trim(), ctrl.signal, 0, 100);
        if (!ctrl.signal.aborted) {
          setChoices(res.items || []);
          setTotal(res.total || 0);
          setOffset(res.offset + (res.items || []).length);
        }
      } catch (err) { if (!ctrl.signal.aborted) setChoiceError(err.message || 'Doctor search failed.'); }
      finally { if (!ctrl.signal.aborted) setLoading(false); }
    }, 240);
    return () => { clearTimeout(timer); ctrl.abort(); };
  }, [all, query]);
  async function loadMore() {
    if (loadingMore || offset >= total) return;
    setLoadingMore(true); setChoiceError('');
    try {
      const res = await listBestPracticeDoctorChoices(query.trim(), undefined, offset, 100);
      if (queryRef.current.trim() !== query.trim()) return;
      setChoices((current) => [...current, ...(res.items || []).filter((doctor) => !current.some((entry) => entry.id === doctor.id))]);
      setOffset(res.offset + (res.items || []).length);
      setTotal(res.total || 0);
    } catch (err) { setChoiceError(err.message || 'More Doctors could not be loaded.'); }
    finally { setLoadingMore(false); }
  }
  const toggle = (doctor) => setSelected((current) => current.some((d) => d.id === doctor.id)
    ? current.filter((d) => d.id !== doctor.id) : [...current, doctor]);
  return <fieldset className="bp-audience">
    <legend>Audience</legend>
    <label className="bp-radio"><input type="radio" checked={all} onChange={() => setAll(true)} /> All eligible Doctors</label>
    <label className="bp-radio"><input type="radio" checked={!all} onChange={() => setAll(false)} /> Selected Doctors</label>
    {!all && <div className="bp-doctor-pick">
      <label className="bp-search"><Search size={16} aria-hidden="true" /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a Doctor" aria-label="Find a Doctor" /></label>
      {loading && <small>Searching…</small>}
      {choiceError && <small className="bp-error">{choiceError}</small>}
      {!!choices.length && <div className="bp-doctor-results">{choices.map((doctor) => <button key={doctor.id} type="button" onClick={() => toggle(doctor)} className={selected.some((d) => d.id === doctor.id) ? 'is-selected' : ''}>
        <span>{doctor.name}<small>{doctor.doctorNumber || 'Doctor number unavailable'}</small></span>{selected.some((d) => d.id === doctor.id) && <Check size={15} />}
      </button>)}</div>}
      {offset < total && <button type="button" className="bp-load-more" disabled={loadingMore || loading} onClick={() => void loadMore()}>{loadingMore ? 'Loading…' : 'Load more Doctors'}</button>}
      {selected.length > 0 && <div className="bp-selected">{selected.map((d) => <span key={d.id}>{d.name}<button type="button" aria-label={`Remove ${d.name}`} onClick={() => toggle(d)}><X size={13} /></button></span>)}</div>}
      {!selected.length && !query && <small>Search and add at least one Doctor.</small>}
    </div>}
  </fieldset>;
}

function ItemEditor({ item, onClose, onSaved }) {
  const [kind, setKind] = useState(item?.kind || 'faq');
  const [title, setTitle] = useState(item?.title || '');
  const [body, setBody] = useState(item?.body || '');
  const [videoUrl, setVideoUrl] = useState(item?.videoUrl || '');
  const [attachment, setAttachment] = useState(item?.attachmentId ? { id: item.attachmentId, name: item.attachmentName, state: 'verified', scannerStatus: 'clean' } : null);
  const [all, setAll] = useState(item?.audienceAll !== false);
  const [selected, setSelected] = useState(() => (item?.doctorTargets || []).map((doctor) => ({
    id: doctor.id, name: doctor.name, doctorNumber: doctor.doctorNumber,
  })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);
  const [publish, setPublish] = useState(item?.state === 'published');
  const isFileKind = kind === 'pdf' || kind === 'video_upload';
  const allowedTypes = kind === 'pdf' ? 'application/pdf' : 'video/mp4,video/webm';
  async function chooseFile(file) {
    if (!file) return;
    setUploading(true); setError('');
    try {
      const result = await uploadBestPracticeFile(file);
      if (result.state !== 'verified' || result.scannerStatus !== 'clean') {
        throw new Error('File is not ready for use. Wait for a clean scan, then upload again.');
      }
      setAttachment(result);
    } catch (e) { setError(e.message || 'Upload failed.'); }
    finally { setUploading(false); }
  }
  async function save(e) {
    e.preventDefault();
    if (busy) return;
    if (!all && !selected.length && !item?.doctorIds?.length) { setError('Choose at least one Doctor.'); return; }
    if (isFileKind && !attachment?.id) { setError('Upload a verified file before saving.'); return; }
    setBusy(true); setError('');
    const payload = {
      kind, title: title.trim(), audienceAll: all,
      doctorIds: all ? [] : (selected.length ? selected.map((d) => d.id) : (item?.doctorIds || [])),
      publish,
      ...(kind === 'faq' ? { body: body.trim() } : {}),
      ...(kind === 'video_link' ? { videoUrl: videoUrl.trim() } : {}),
      ...(isFileKind ? { attachmentId: attachment.id } : {}),
      ...(item ? { expectedVersion: item.version } : {}),
    };
    try {
      const saved = item ? await updateBestPractice(item.id, payload) : await createBestPractice(payload);
      onSaved(saved);
    } catch (e) { setError(e.message || 'Save failed. Your changes are preserved.'); }
    finally { setBusy(false); }
  }
  return <div className="bp-overlay" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
    <section className="bp-dialog" role="dialog" aria-modal="true" aria-labelledby="bp-editor-title">
      <header><div><span className="bp-kicker">Best Practices</span><h2 id="bp-editor-title">{item ? 'Edit material' : 'New material'}</h2></div><button type="button" className="bp-close" onClick={onClose} aria-label="Close editor"><X size={19} /></button></header>
      <form onSubmit={save}>
        <label className="bp-field">Material type<select value={kind} onChange={(e) => { setKind(e.target.value); setAttachment(null); }}><option value="faq">FAQ</option><option value="video_link">Provider video link</option><option value="video_upload">Uploaded video</option><option value="pdf">PDF resource</option></select></label>
        <label className="bp-field">Title<input required maxLength="180" value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        {kind === 'faq' && <label className="bp-field">Answer<textarea required rows="7" value={body} onChange={(e) => setBody(e.target.value)} /></label>}
        {kind === 'video_link' && <label className="bp-field">Trusted provider video URL<input required type="url" value={videoUrl} onChange={(e) => setVideoUrl(e.target.value)} placeholder="https://" /></label>}
        {isFileKind && <div className="bp-field"><span>Verified {kind === 'pdf' ? 'PDF' : 'video'}</span><label className="bp-upload"><Upload size={18} /><span>{attachment?.name || (uploading ? 'Uploading and scanning…' : 'Choose file')}</span><input type="file" accept={allowedTypes} disabled={uploading} onChange={(e) => void chooseFile(e.target.files?.[0])} /></label>{attachment && <small className="bp-file-ready"><Check size={14} /> {attachment.name} · verified</small>}</div>}
        <AudiencePicker all={all} setAll={setAll} selected={selected} setSelected={setSelected} />
        <label className="bp-publish"><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> Publish now</label>
        {error && <p className="bp-error" role="alert">{error}</p>}
        <footer><button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={onClose}>Cancel</button><button className="admin-button" disabled={busy || uploading}>{busy ? 'Saving…' : item ? 'Save changes' : 'Save material'}</button></footer>
      </form>
    </section>
  </div>;
}

function MaterialDrawer({ heading, material, closeLabel, className, onClose, children }) {
  const dialogRef = useRef(null);
  const headingId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => { dialog.close(); document.body.style.overflow = previousOverflow; if (previousFocus?.isConnected) previousFocus.focus(); };
  }, []);
  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const b = event.currentTarget.getBoundingClientRect();
    if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) onClose();
  }
  return <dialog ref={dialogRef} className={`po-activity-drawer bp-drawer ${className}`} aria-labelledby={headingId}
    onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={closeOnBackdrop}>
    <header className="po-activity-drawer__header">
      <div><p className="po-activity-drawer__number">{material}</p><h2 id={headingId}>{heading}</h2></div>
      <button type="button" className="bp-close" onClick={onClose} aria-label={closeLabel}><X size={19} /></button>
    </header>
    <div className="po-activity-drawer__body">{children}</div>
  </dialog>;
}

function ActivityDrawer({ item, onClose }) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setState({ loading: true, error: '', data: null });
    bestPracticeActivity(item.id, ctrl.signal).then((data) => setState({ loading: false, error: '', data }))
      .catch((e) => { if (!ctrl.signal.aborted) setState({ loading: false, error: e.message || 'Activity could not be loaded.', data: null }); });
    return () => ctrl.abort();
  }, [item.id, attempt]);
  return <MaterialDrawer heading="Doctor activity" material={item.title} closeLabel="Close activity" className="bp-drawer--activity" onClose={onClose}>
    {state.loading ? <Skeletons /> : state.error ? <div className="bp-state"><p role="alert">{state.error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)}>Retry</button></div>
      : <><div className="bp-activity-summary"><strong>{state.data.total}</strong><span>assigned Doctors</span></div>
        <ul className="bp-activity-list">{state.data.items.map((row) => <li key={row.doctorId}>
          <strong>{row.doctorName}</strong><span className={`bp-status bp-status--${row.status}`}>{row.status.replace('_', ' ')}</span>
          <small>{row.doctorNumber || '—'}</small><small>{row.completedAt ? `Completed ${timestampLabel(row.completedAt)}` : row.openedAt ? `Opened ${timestampLabel(row.openedAt)}` : 'Not opened'}</small>
        </li>)}</ul>
      </>}
  </MaterialDrawer>;
}

function RevisionFile({ itemId, revision }) {
  const [file, setFile] = useState({ status: 'idle', url: '', error: '' });
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => () => { if (file.url) URL.revokeObjectURL(file.url); }, [file.url]);
  async function prepare() {
    const ctrl = new AbortController();
    request.current = ctrl;
    setFile({ status: 'loading', url: '', error: '' });
    try {
      const blob = await readBestPracticeRevisionFile(itemId, revision.revisionId, ctrl.signal);
      if (!ctrl.signal.aborted) setFile({ status: 'ready', url: URL.createObjectURL(blob), error: '' });
    } catch (e) {
      if (!ctrl.signal.aborted) setFile({ status: 'idle', url: '', error: e.message || 'Private file could not be opened.' });
    }
  }
  return <div className="bp-revision-file">
    <span><FileText size={15} aria-hidden="true" /> {revision.attachmentName}</span>
    {file.status === 'ready'
      ? <><a href={file.url} target="_blank" rel="noopener noreferrer">Open in a new tab</a><a href={file.url} download={revision.attachmentName}>Download</a></>
      : <button type="button" className="bp-load-more" disabled={file.status === 'loading'} onClick={() => void prepare()}>{file.status === 'loading' ? 'Loading…' : 'Load file'}</button>}
    {file.error && <small className="bp-error" role="alert">{file.error}</small>}
  </div>;
}

function HistoryDrawer({ item, onClose }) {
  const [state, setState] = useState({ loading: true, error: '', data: null });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const ctrl = new AbortController();
    setState({ loading: true, error: '', data: null });
    bestPracticeHistory(item.id, ctrl.signal).then((data) => { if (!ctrl.signal.aborted) setState({ loading: false, error: '', data }); })
      .catch((e) => { if (!ctrl.signal.aborted) setState({ loading: false, error: e.message || 'History could not be loaded.', data: null }); });
    return () => ctrl.abort();
  }, [item.id, attempt]);
  return <MaterialDrawer heading="Revision history" material={item.title} closeLabel="Close history" className="bp-drawer--history" onClose={onClose}>
    <p className="po-activity-drawer__description">Read-only record of saved revisions.</p>
    {state.loading ? <Skeletons /> : state.error ? <div className="bp-state"><p role="alert">{state.error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => setAttempt((n) => n + 1)}>Retry</button></div>
      : <ol className="bp-revision-list">{state.data.items.map((revision) => <li key={revision.revisionId}>
        <details open={Boolean(revision.current)}>
          <summary>
            <span className="bp-revision-head"><strong>Revision {revision.revision}</strong>{revision.current && <span>Current</span>}<span className={`bp-state-tag bp-state-tag--${revision.state || 'unknown'}`}>{revision.state || 'State not recorded'}</span></span>
            <span className="bp-revision-title">{revision.title}</span>
            <span className="bp-item-meta"><span>Saved by {revision.author || 'Unknown author'}</span><i /><span>{timestampLabel(revision.createdAt)}</span><i /><span>{kindName(revision.kind)}</span></span>
          </summary>
          <div className="bp-revision-body">
            {revision.body && <div className="bp-prose">{revision.body}</div>}
            {revision.videoUrl && <a className="bp-revision-link" href={revision.videoUrl} target="_blank" rel="noopener noreferrer">{revision.videoUrl}</a>}
            {revision.attachmentId && <RevisionFile itemId={item.id} revision={revision} />}
            <div className="bp-revision-audience"><strong>Audience:</strong> {revision.audienceAll ? 'All eligible Doctors' : <details><summary>{revision.doctorTargets.length} selected Doctors</summary><ul>{revision.doctorTargets.map((doctor) => <li key={doctor.id}>{doctor.name} · {doctor.doctorNumber || '—'}</li>)}</ul></details>}</div>
          </div>
        </details>
      </li>)}</ol>}
  </MaterialDrawer>;
}

export default function BestPractices() {
  const confirm = usePlatformConfirm();
  const [state, setState] = useState({ status: 'loading', items: [], error: '' });
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [kindFilter, setKindFilter] = useState('all');
  const [editor, setEditor] = useState(null);
  const [activity, setActivity] = useState(null);
  const [history, setHistory] = useState(null);
  const [pending, setPending] = useState('');
  const thumbnails = useThumbnails(readAdminBestPracticeThumbnail);
  const load = useCallback((signal) => listAdminBestPractices(signal), []);
  useEffect(() => {
    const ctrl = new AbortController();
    setState((s) => ({ ...s, status: 'loading', error: '' }));
    load(ctrl.signal).then((data) => { if (!ctrl.signal.aborted) setState({ status: 'ready', items: data.items || [], error: '' }); })
      .catch((e) => { if (!ctrl.signal.aborted) setState({ status: 'error', items: [], error: e.message || 'Best Practices could not be loaded.' }); });
    return () => ctrl.abort();
  }, [attempt, load]);
  const filtered = useMemo(() => state.items.filter((item) => matchesKindFilter(item.kind, kindFilter)
    && `${item.title} ${item.body || ''}`.toLowerCase().includes(query.toLowerCase().trim())), [state.items, query, kindFilter]);
  async function archive(item) {
    if (!await confirm(`Archive “${item.title}”? Doctors will no longer see this material.`, { actionLabel: 'Archive' })) return;
    setPending(item.id);
    try { await archiveBestPractice(item.id, item.version); setState((s) => ({ ...s, items: s.items.map((x) => x.id === item.id ? { ...x, state: 'archived' } : x) })); }
    catch (e) { setState((s) => ({ ...s, error: e.message || 'Archive failed. Reload before trying again.' })); }
    finally { setPending(''); }
  }
  return <AdminLayout title="Best Practices">
    <div className="bp-page bp-admin">
      <div className="bp-page-head"><div><p className="bp-kicker">Learning library</p><h1>Best Practices</h1><p>Manage guidance for Doctors.</p></div><button className="admin-button" onClick={() => setEditor({ mode: 'new' })}><Plus size={17} /> Add material</button></div>
             <section className="order-count-summary" aria-label="Library summary">
        <div className="order-count-summary__cards">
          <div className="order-count-summary__card"><strong>{state.items.length}</strong><span>Total materials</span></div>
          <div className="order-count-summary__card"><strong>{state.items.filter((x) => x.state === 'published').length}</strong><span>Published</span></div>
        </div>
      </section>
      {state.error && <div className="bp-alert" role="alert">{state.error}<button type="button" onClick={() => setAttempt((n) => n + 1)}>Reload</button></div>}
      <section className="bp-library">
        <div className="bp-toolbar"><label className="bp-search"><Search size={16} /><input aria-label="Search materials" placeholder="Search title or content" value={query} onChange={(e) => setQuery(e.target.value)} /></label><KindFilter value={kindFilter} onChange={setKindFilter} />{state.status === 'ready' && <span className="bp-result-count" role="status">{countLabel(filtered.length)}</span>}<button className="admin-button admin-button--secondary bp-refresh" onClick={() => setAttempt((n) => n + 1)}>Refresh</button></div>
        {state.status === 'loading' ? <Skeletons /> : state.status === 'error' ? <div className="bp-state">Library unavailable. Use Reload to try again.</div> : filtered.length === 0 ? <div className="bp-empty"><span className="bp-empty-icon"><BookOpen size={22} /></span><strong>{state.items.length ? `No matching ${filterNoun(kindFilter)}` : 'No materials yet'}</strong><span>{state.items.length ? 'Adjust the search or type filter.' : 'Add a clinical FAQ, trusted video or document to begin.'}</span>{!state.items.length && <button className="admin-button admin-button--secondary" onClick={() => setEditor({ mode: 'new' })}>Add material</button>}</div> :
          <div className="bp-card-grid">{filtered.map((item) => <article key={item.id} className="bp-card">
            <MaterialMedia item={item} store={thumbnails} />
            <div className="bp-card-body"><div className="bp-item-title"><h2>{item.title}</h2><span className={`bp-state-tag bp-state-tag--${item.state}`}>{item.state}</span></div><div className="bp-item-meta"><span>{kindName(item.kind)}</span><i /> <span>{item.audienceAll ? 'All eligible Doctors' : `${item.doctorIds?.length || 0} selected Doctors`}</span><i /> <span>Updated {dateLabel(item.updatedAt)}</span></div>{item.body && <p>{item.body.slice(0, 150)}{item.body.length > 150 ? '…' : ''}</p>}</div>
            <div className="bp-card-footer bp-item-actions">{item.state !== 'archived' && <button className="bp-action" type="button" onClick={() => setEditor({ mode: 'edit', item })} aria-label={`Edit ${item.title}`}><Pencil size={16} /><span>Edit</span></button>}<button className="bp-action" type="button" onClick={() => setHistory(item)} aria-label={`View history for ${item.title}`}><History size={16} /><span>History</span></button>{item.state === 'published' && <button className="bp-action" type="button" onClick={() => setActivity(item)} aria-label={`View activity for ${item.title}`}><Activity size={16} /><span>Activity</span></button>}{item.state !== 'archived' && <button disabled={pending === item.id} className="bp-action bp-action--danger" type="button" onClick={() => void archive(item)} aria-label={`Archive ${item.title}`}><Archive size={16} /><span>{pending === item.id ? 'Archiving' : 'Archive'}</span></button>}</div>
          </article>)}</div>}
      </section>
      {editor && <ItemEditor key={editor.item?.id || 'new'} item={editor.item} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); setAttempt((n) => n + 1); }} />}
      {activity && <ActivityDrawer key={activity.id} item={activity} onClose={() => setActivity(null)} />}
      {history && <HistoryDrawer key={history.id} item={history} onClose={() => setHistory(null)} />}
    </div>
  </AdminLayout>;
}
