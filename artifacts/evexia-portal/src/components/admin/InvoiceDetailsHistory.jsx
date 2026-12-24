import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FIELD_LABELS, loadInvoiceHistory } from '../../services/serverInvoiceSettings.js';
import InvoiceQRInspectDialog from './InvoiceQRInspectDialog.jsx';

function Text({ value }) {
  return value === '' ? <span className="invd-blank">(blank)</span> : <span>{value}</span>;
}

function formatWhen(iso) {
  try { return new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }); }
  catch { return iso; }
}

// Read-only, paginated history. refreshKey changes after each confirmed save.
export default function InvoiceDetailsHistory({ refreshKey, owner }) {
  const [items, setItems] = useState([]);
  const [next, setNext] = useState(null);
  const [cursors, setCursors] = useState([null]);
  const [pageIndex, setPageIndex] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [inspect, setInspect] = useState(null);
  const sequence = useRef(0);

  async function load(before = null, targetPage = 0) {
    const seq = ++sequence.current;
    setBusy(true); setError('');
    try {
      const page = await loadInvoiceHistory(before);
      if (seq !== sequence.current) return;
      setItems(page.items);
      setNext(page.next_before_version);
      setPageIndex(targetPage);
      setCursors((previous) => [...previous.slice(0, targetPage), before]);
      setLoaded(true);
    } catch (cause) {
      if (seq === sequence.current) setError(cause?.message || 'Change history could not be loaded.');
    } finally {
      if (seq === sequence.current) setBusy(false);
    }
  }

  useEffect(() => { setItems([]); setNext(null); setCursors([null]); setPageIndex(0); setLoaded(false); setInspect(null); load(); return () => { sequence.current++; }; }, [refreshKey, owner]);

  return <div className="invd-history" aria-busy={busy}>
    {error && <div className="admin-feedback admin-feedback--error" role="alert">{error}
      <button type="button" className="admin-button admin-button--secondary" disabled={busy} data-testid="button-retry-history" onClick={() => load(cursors[pageIndex], pageIndex)}>Retry history</button></div>}
    {!busy && !error && loaded && items.length === 0 && <p data-testid="text-history-empty">No saved versions yet. The first save will appear here with every field, including blanks.</p>}
    <ol>{items.map((item) => <li key={item.version} className="invd-rev" data-testid={`row-history-${item.version}`}>
      <div className="invd-rev__head"><strong>Version {item.version}</strong><time dateTime={item.changed_at}>{formatWhen(item.changed_at)}</time><span>by {item.actor.label}</span></div>
      {item.changes.length === 0 && <p className="invd-blank">No field values changed.</p>}
      {item.changes.length > 0 && <ul className="invd-changes" aria-label={`Changed fields for version ${item.version}`}>
        {item.changes.map((change, index) => <li key={`${change.field}-${index}`}>
          <strong>{FIELD_LABELS[change.field] || change.field}</strong>
          <dl><dt>Before</dt><dd><Text value={change.before} /></dd><dt>After</dt><dd><Text value={change.after} /></dd></dl>
        </li>)}
      </ul>}
      {(item.qr_before || item.qr_after) && <div className="invd-actions">
        {item.qr_before && <button type="button" className="admin-button admin-button--secondary" data-testid={`button-inspect-qr-before-${item.version}`}
          onClick={() => setInspect({ version: item.qr_before.version, label: `QR before version ${item.version}` })}>Inspect QR before (v{item.qr_before.version})</button>}
        {item.qr_after && <button type="button" className="admin-button admin-button--secondary" data-testid={`button-inspect-qr-after-${item.version}`}
          onClick={() => setInspect({ version: item.qr_after.version, label: `QR after version ${item.version}` })}>Inspect QR after (v{item.qr_after.version})</button>}
      </div>}
    </li>)}</ol>
    {busy && <div className="invd-skeleton" aria-label="Loading history" />}
    <div className="invd-actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={busy} data-testid="button-refresh-history" onClick={() => load()}>Refresh history</button>
      {pageIndex > 0 && <button type="button" className="admin-button admin-button--secondary" disabled={busy} onClick={() => load(cursors[pageIndex - 1], pageIndex - 1)}>Newer versions</button>}
      {next && <button type="button" className="admin-button admin-button--secondary" disabled={busy} data-testid="button-older-history" onClick={() => load(next, pageIndex + 1)}>Older versions</button>}
      {loaded && <span role="status">History page {pageIndex + 1}</span>}
    </div>
    {/* Outside the drawer, so the viewer covers the window and closes on its own. */}
    {inspect && createPortal(<InvoiceQRInspectDialog version={inspect.version} label={inspect.label} onClose={() => setInspect(null)} />,
      document.querySelector('.admin-shell') || document.body)}
  </div>;
}
