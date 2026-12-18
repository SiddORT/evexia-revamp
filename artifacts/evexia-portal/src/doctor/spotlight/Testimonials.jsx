import { useEffect, useRef, useState } from 'react';
import { Link } from 'wouter';
import { Eye, History, LayoutGrid, LayoutTemplate, List, MailQuestion, MessageSquareQuote, Plus, RotateCcw, Star, Table2, Trash2, X } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import { DOSES } from '../../services/serverImmunotherapy.js';
import DoctorFilterBar from '../DoctorFilterBar.jsx';
import SavedImage from './SavedImage.jsx';
import useRemoteChoices from './useRemoteChoices.js';
import RecordPanel from './RecordPanel.jsx';
import ConsentRequest from './ConsentRequest.jsx';
import DownloadCount from './DownloadCount.jsx';
import EditAction from './EditAction.jsx';
import { ConsentBadge } from './consentUi.jsx';
import { CONSENT_LIMIT, PAGE_SIZE, deleteTestimonial, listTestimonials, searchCategories, registrationDuration, kolkataDay, displayDate, errorText } from './spotlightApi.js';
import './spotlight.css';

const VIEWS = [['card', 'Cards', LayoutGrid], ['list', 'List', List], ['table', 'Table', Table2]];

const Stars = ({ n }) => <span className="spot-stars" aria-label={`Rated ${n} of 5`} data-testid="text-rating">
  {[1, 2, 3, 4, 5].map((i) => <Star key={i} size={14} aria-hidden="true" className={i <= n ? 'is-on' : ''} />)}</span>;
const Outcome = ({ o }) => <span className={`spot-chip spot-chip--${String(o).toLowerCase()}`}>{o}</span>;

function Pick({ r, selected, onToggle, full }) {
  if (r.consentAvailable !== true) return null;
  const on = selected.has(r.id);
  return <label className="spc-check"><input type="checkbox" checked={on} disabled={r.consentAvailable !== true || (!on && full)} onChange={() => onToggle(r.id)}
    aria-label={`Select testimonial from ${r.patient?.name || 'patient'} for a consent request`} data-testid={`check-select-${r.id}`} /></label>;
}
function Actions({ r, onOpen, onDelete, deletingId }) {
  const who = r.patient?.name || 'patient';
  const designLabel = r.editingAvailable ? 'Design & PDF' : 'Design';
  return <div className="spc-row-actions">
    <EditAction record={r} />
    <button type="button" className="admin-button admin-button--secondary spot-icon-btn spot-icon-btn--danger"
      aria-label={`Delete testimonial from ${who}`} title="Delete testimonial"
      disabled={Boolean(deletingId)} onClick={() => onDelete(r)} data-testid={`button-delete-${r.id}`}>
      <Trash2 size={16} aria-hidden="true" />
    </button>
    {r.consentAvailable !== true && <button type="button" className="admin-button admin-button--secondary spot-icon-btn"
      aria-label={`View testimonial from ${who}`} title="View testimonial"
      onClick={() => onOpen(r, 'content')} data-testid={`button-view-testimonial-${r.id}`}>
      <Eye size={16} aria-hidden="true" />
    </button>}
    {r.consentAvailable === true && <>
      <button type="button" className="admin-button admin-button--secondary spot-icon-btn" aria-label={`Get consent for ${who}`} title="Get consent"
        onClick={() => onOpen(r, 'consent')} data-testid={`button-get-consent-${r.id}`}><MailQuestion size={16} aria-hidden="true" /></button>
      <button type="button" className="admin-button admin-button--secondary spot-icon-btn" aria-label={`${designLabel} for ${who}`} title={designLabel}
        onClick={() => onOpen(r, 'design')} data-testid={`button-design-${r.id}`}><LayoutTemplate size={16} aria-hidden="true" /></button>
      <button type="button" className="admin-button admin-button--secondary spot-icon-btn" aria-label={`History for ${who}`} title="History"
        onClick={() => onOpen(r, 'history')} data-testid={`button-history-${r.id}`}><History size={16} aria-hidden="true" /></button>
    </>}
  </div>;
}

function Entry({ r, view, today, selected, onToggle, full, onOpen, onDelete, deletingId }) {
  const dur = registrationDuration(r.patient?.registeredAt, today);
  const durText = dur ? dur.text : 'Unavailable';
  const imgs = (r.beforeImageId || r.afterImageId) && <div className="spot-pair">
    <SavedImage testimonialId={r.id} imageId={r.beforeImageId} label="Before" />
    <SavedImage testimonialId={r.id} imageId={r.afterImageId} label="After" /></div>;
  return <article className={`spot-entry spot-entry--${view}`} data-testid={`card-testimonial-${r.id}`}>
    <header className="spot-entry__head">
      <Pick r={r} selected={selected} onToggle={onToggle} full={full} />
      <div><h3>{r.patient?.name || 'Patient unavailable'}</h3><span className="spot-code">{r.patient?.code}</span></div>
      <Outcome o={r.outcome} />
    </header>
    <blockquote className="spot-quote">{r.text}</blockquote>
    {imgs}
    <dl className="spot-facts">
      <div><dt>Dosage</dt><dd>{r.dosage}</dd></div>
      <div><dt>Allergen Category</dt><dd>{r.category?.name || 'Unavailable'}</dd></div>
      <div><dt title="Calendar days since patient registration in Asia/Kolkata, not treatment duration.">Since registration</dt><dd>{durText}</dd></div>
      <div><dt>Date</dt><dd>{displayDate(r.date)}</dd></div>
    </dl>
    {r.comments && <p className="spot-comments"><span>Comments</span>{r.comments}</p>}
    <ConsentBadge id={r.id} status={r.consentStatus} info={r.consentInfo} compact />
    <DownloadCount count={r.downloads} />
    <footer><Stars n={r.rating} /><Actions r={r} onOpen={onOpen} onDelete={onDelete} deletingId={deletingId} /></footer>
  </article>;
}

export default function Testimonials({ authorized = true, saved = '', openPdfRecord = null }) {
  const confirm = usePlatformConfirm();
  const [view, setView] = useState('card');
  const [filters, setFilters] = useState({ category: null, dosage: '' });
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const quietRefresh = useRef(false);
  const [today, setToday] = useState(kolkataDay);
  const cats = useRemoteChoices(searchCategories);
  // Bounded, explicit selection of visible records only; cleared on page/filter change.
  const [selected, setSelected] = useState(() => new Set());
  const [panel, setPanel] = useState(() => openPdfRecord ? { r: openPdfRecord, tab: 'design' } : null);
  const [asking, setAsking] = useState(null);
  const [deletingId, setDeletingId] = useState(null);
  const [actionNotice, setActionNotice] = useState('');
  const [actionError, setActionError] = useState('');
  const full = selected.size >= CONSENT_LIMIT;
  const toggle = (id) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else if (n.size < CONSENT_LIMIT) n.add(id); return n; });
  const open = (r, tab) => tab === 'consent' ? setAsking([r.id]) : setPanel({ r, tab });
  const refreshConsent = () => { quietRefresh.current = true; setAttempt((n) => n + 1); };
  async function handleDelete(r) {
    if (deletingId) return;
    const ok = await confirm(
      `Delete testimonial from ${r.patient?.name || 'this patient'}? It will be removed from Testimonials and Success Stories.`,
      { title: 'Delete testimonial?', actionLabel: 'Delete testimonial', destructive: true },
    );
    if (!ok) return;
    setDeletingId(r.id); setActionNotice(''); setActionError('');
    try {
      await deleteTestimonial(r.id);
      setSelected((s) => { if (!s.has(r.id)) return s; const n = new Set(s); n.delete(r.id); return n; });
      setPanel((p) => (p?.r?.id === r.id ? null : p));
      setActionNotice('Testimonial deleted.');
      quietRefresh.current = true;
      setAttempt((n) => n + 1);
    } catch (e) {
      setActionError(errorText(e, 'The testimonial could not be deleted.'));
    } finally {
      setDeletingId(null);
    }
  }
  useEffect(() => {
    const refresh = () => { quietRefresh.current = true; setAttempt((n) => n + 1); };
    window.addEventListener('doctor-download-recorded', refresh);
    return () => window.removeEventListener('doctor-download-recorded', refresh);
  }, []);
  useEffect(() => { setSelected(new Set()); }, [filters, offset]);

  useEffect(() => { const t = setInterval(() => setToday(kolkataDay()), 60000); return () => clearInterval(t); }, []);
  useEffect(() => {
    if (!authorized) return undefined;
    const ctrl = new AbortController();
    if (!quietRefresh.current) setLoading(true);
    quietRefresh.current = false; setError('');
    listTestimonials({ categoryId: filters.category?.id, dosage: filters.dosage, offset }, ctrl.signal)
      .then((d) => {
        if (ctrl.signal.aborted) return;
        if (!d.items.length && offset > 0) {
          setOffset(Math.max(0, Math.ceil(d.total / PAGE_SIZE) - 1) * PAGE_SIZE);
        }
        setData(d); setLoading(false);
      })
      .catch((e) => { if (!ctrl.signal.aborted) { setError(errorText(e, 'Testimonials could not be loaded.')); setLoading(false); } });
    return () => ctrl.abort();
  }, [filters, offset, attempt, authorized]);

  const filtered = Boolean(filters.category || filters.dosage);
  const clear = () => { setFilters({ category: null, dosage: '' }); setOffset(0); };
  const items = data?.items || [];
  const total = data?.total ?? 0;
  const page = Math.floor(offset / PAGE_SIZE) + 1, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return <div className="spot spot--testimonials">
    <div className="admin-page-head spot-head">
      <div><h1 tabIndex={-1}>Testimonials</h1>
        <p className="admin-page-head__description">Words from your own patients, kept private to you. Patient-reported experiences are not clinical verification or treatment advice.</p></div>
      <div className="admin-mr-head-actions mrw-actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={loading || !authorized} onClick={() => setAttempt((n) => n + 1)}><RotateCcw size={16} aria-hidden="true" /> Refresh</button>
        <Link href="/doctor/customer-spotlight/testimonials/new" className="admin-button" data-testid="button-add-testimonial"><Plus size={18} aria-hidden="true" /> Add Testimonial</Link>
      </div>
    </div>
    {saved && <div className="spot-notice is-ok" role="status">{saved} {data?.consentAvailable === true && 'Use Get consent on the saved entry to review a consent request.'}</div>}
    {actionNotice && <div className="spot-notice is-ok" role="status" data-testid="status-testimonial-deleted">{actionNotice}</div>}
    {actionError && <div className="spot-notice is-warn" role="alert" data-testid="error-testimonial-delete">{actionError}</div>}
    {!loading && !error && data?.consentAvailable === false && <p className="spot-notice" role="status">Testimonials are private. Consent and saved designs are not enabled.</p>}
    {data?.consentAvailable === true && selected.size > 0 && <div className="spc-selbar" role="region" aria-label="Selection" data-testid="bar-selection">
      <strong>{selected.size} selected</strong><span>of at most {CONSENT_LIMIT}, on this page only</span>
      <button type="button" className="admin-button admin-button--secondary" onClick={() => setSelected(new Set())} data-testid="button-clear-selection"><X size={15} aria-hidden="true" /> Clear</button>
      <button type="button" className="admin-button" onClick={() => setAsking([...selected])} data-testid="button-request-consent"><MailQuestion size={15} aria-hidden="true" /> Request marketing consent</button>
    </div>}

    <DoctorFilterBar
      id="testimonial-filters"
      activeCount={[filters.category, filters.dosage].filter(Boolean).length}
      onClear={clear}
      clearLabel="Clear filters"
      clearTestId="button-clear-filters"
      right={
        <div className="spot-views" role="group" aria-label="View">
          {VIEWS.map(([k, l, Icon]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} data-testid={`button-view-${k}`}><Icon size={16} aria-hidden="true" /><span>{l}</span></button>)}
        </div>
      }
    >
      <section className="spot-toolbar spot-toolbar--inner" aria-label="Filters">
        <div className="spot-filter">
          <label className="spot-label" htmlFor="spot-f-category">Allergen Category</label>
          <SearchableControl id="spot-f-category" label="Allergen Category filter" value={filters.category?.id ?? ''} selectedLabel={filters.category?.name || ''}
            placeholder="All categories" choices={cats.items.map((c) => ({ value: c.id, label: c.name }))} onSearch={cats.search} loading={cats.loading}
            feedback={cats.error || (cats.loading ? 'Searching…' : cats.capped ? 'Showing the first 100 matches. Refine your search.' : '')}
            action={cats.error ? { label: 'Retry', run: cats.retry } : cats.cursor ? { label: 'Load more categories', run: cats.more, pending: cats.loading } : undefined}
            onChange={(id) => { const c = cats.items.find((x) => x.id === id); if (c) { setFilters((f) => ({ ...f, category: c })); setOffset(0); } }} testId="filter-category" />
        </div>
        <div className="spot-filter">
          <label className="spot-label" htmlFor="spot-f-dosage">Type / Dosage</label>
          <SearchableControl id="spot-f-dosage" label="Dosage filter" value={filters.dosage} selectedLabel={filters.dosage || 'All dosages'}
            placeholder="All dosages" choices={[{ value: '', label: 'All dosages' }, ...DOSES.map((d) => ({ value: d, label: d }))]}
            onChange={(value) => { setFilters((f) => ({ ...f, dosage: value })); setOffset(0); }} minimumMenuWidth={160} testId="filter-dosage" />
        </div>
        {filtered && <button type="button" className="admin-button admin-button--secondary" onClick={clear}>Clear filters</button>}
      </section>
    </DoctorFilterBar>

    <p className="spot-count" role="status" data-testid="text-count">{loading ? 'Loading testimonials…' : error ? '' :
      filtered ? `${total} of ${data?.unfilteredTotal ?? total} testimonials match` : `${total} testimonial${total === 1 ? '' : 's'}`}</p>

    {loading ? <div className="spot-cards" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="spot-entry spot-skel spot-shimmer" />)}</div>
      : error ? <section className="spot-empty is-error" role="alert"><h2>Couldn’t load testimonials</h2><p>{error}</p>
        <button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-list"><RotateCcw size={16} aria-hidden="true" /> Retry</button></section>
      : !items.length ? (filtered || (data?.unfilteredTotal ?? 0) > 0
        ? <section className="spot-empty" data-testid="empty-no-match"><h2>No testimonials match these filters</h2><p>Try a different Allergen Category or dosage.</p><button type="button" className="admin-button admin-button--secondary" onClick={clear}>Clear filters</button></section>
        : <section className="spot-empty" data-testid="empty-testimonials"><span className="spot-empty__mark" aria-hidden="true"><MessageSquareQuote size={28} /></span><h2>No testimonials yet</h2><p>When a patient shares their experience, record it here. Only you can see it.</p>
          <Link href="/doctor/customer-spotlight/testimonials/new" className="admin-button" data-testid="button-add-first-testimonial"><Plus size={16} aria-hidden="true" /> Add the first testimonial</Link></section>)
      : view === 'table' ? <div className="spot-table-wrap" tabIndex={0} role="region" aria-label="Testimonials table">
        <table className="spot-table spot-table--testimonials"><thead><tr>
          <th scope="col" className="spot-col-sel"><span className="spc-sr">Select</span></th>
          <th scope="col" className="spot-col-sr">Sr No.</th>
          <th scope="col" className="spot-col-patient">Patient</th>
          <th scope="col" className="spot-col-dosage">Dosage</th>
          <th scope="col" className="spot-col-cat">Allergen Category</th>
          <th scope="col" className="spot-col-reg">Since registration</th>
          <th scope="col" className="spot-col-date">Date</th>
          <th scope="col" className="spot-col-outcome">Outcome</th>
          <th scope="col" className="spot-col-rating">Rating</th>
          <th scope="col" className="spot-col-quote">Testimonial</th>
          <th scope="col" className="spot-col-comments">Comments</th>
          <th scope="col" className="spot-col-images">Images</th>
          <th scope="col" className="spot-col-consent">Marketing consent</th>
          <th scope="col" className="spot-col-actions">Actions</th>
        </tr></thead>
          <tbody>{items.map((r, index) => { const d = registrationDuration(r.patient?.registeredAt, today); return <tr key={r.id} data-testid={`row-testimonial-${r.id}`}>
            <td className="spot-col-sel"><Pick r={r} selected={selected} onToggle={toggle} full={full} /></td>
            <td className="spot-col-sr">{offset + index + 1}</td>
            <td className="spot-col-patient"><strong>{r.patient?.name}</strong><br /><span className="spot-code">{r.patient?.code}</span></td>
            <td className="spot-col-dosage">{r.dosage}</td>
            <td className="spot-col-cat">{r.category?.name}</td>
            <td className="spot-col-reg">{d ? d.text : 'Unavailable'}</td>
            <td className="spot-col-date">{displayDate(r.date)}</td>
            <td className="spot-col-outcome"><Outcome o={r.outcome} /></td>
            <td className="spot-col-rating"><Stars n={r.rating} /></td>
            <td className="spot-table__text spot-col-quote">{r.text}</td>
            <td className="spot-table__text spot-col-comments">{r.comments || '—'}</td>
            <td className="spot-col-images">{r.beforeImageId || r.afterImageId ? <div className="spot-pair spot-pair--mini"><SavedImage testimonialId={r.id} imageId={r.beforeImageId} label="Before" /><SavedImage testimonialId={r.id} imageId={r.afterImageId} label="After" /></div> : '—'}</td>
            <td className="spot-col-consent"><ConsentBadge id={r.id} status={r.consentStatus} info={r.consentInfo} compact /><br /><DownloadCount count={r.downloads} /></td>
            <td className="spot-col-actions"><Actions r={r} onOpen={open} onDelete={handleDelete} deletingId={deletingId} /></td>
          </tr>; })}</tbody></table></div>
      : <div className={view === 'card' ? 'spot-cards' : 'spot-list'} aria-busy={loading}>{items.map((r) => <Entry key={r.id} r={r} view={view} today={today} selected={selected} onToggle={toggle} full={full} onOpen={open} onDelete={handleDelete} deletingId={deletingId} />)}</div>}

    {!error && total > PAGE_SIZE && <nav className="spot-pager" aria-label="Pages">
      <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} data-testid="button-prev">Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="admin-button admin-button--secondary" disabled={offset + PAGE_SIZE >= total || offset + PAGE_SIZE > 1000000 || loading} onClick={() => setOffset(offset + PAGE_SIZE)} data-testid="button-next">Next</button>
    </nav>}
    {panel && <RecordPanel record={panel.r} initialTab={panel.tab} onClose={() => setPanel(null)} onChanged={() => setAttempt((n) => n + 1)} />}
    {asking && <ConsentRequest ids={asking} onClose={() => { setAsking(null); setSelected(new Set()); refreshConsent(); }} onDone={refreshConsent} />}
  </div>;
}
