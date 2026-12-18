import { useEffect, useRef, useState } from 'react';
import EditAction from './EditAction.jsx';
import DownloadCount from './DownloadCount.jsx';
import { BookOpenText, Eye, LayoutGrid, RotateCcw, Table2 } from 'lucide-react';
import SearchableControl from '../../components/admin/SearchableControl.jsx';
import { DOSES } from '../../services/serverImmunotherapy.js';
import { StoryTemplate } from '../StoryTemplates.jsx';
import { storyTemplate } from '../storyCatalogue.js';
import DoctorFilterBar from '../DoctorFilterBar.jsx';
import useRemoteChoices from './useRemoteChoices.js';
import RecordPanel, { PdfButton } from './RecordPanel.jsx';
import { PAGE_SIZE, displayDate, errorText, kolkataDay, listTestimonials, searchCategories } from './spotlightApi.js';
import './spotlight.css';

const EMPTY = { category: null, dosage: '', dateFrom: '', dateTo: '' };
const VIEWS = [['card', 'Cards', LayoutGrid], ['table', 'Table', Table2]];

const ViewBtn = ({ r, onOpen }) => <button
  type="button"
  className="admin-button admin-button--secondary spot-icon-btn"
  title="View saved design"
  aria-label={`View saved design for ${r.patient?.name || 'patient'}`}
  onClick={() => onOpen(r)}
  data-testid={`button-view-design-${r.id}`}
>
  <Eye size={16} aria-hidden="true" />
</button>;
const EditBtn = ({ r }) => <EditAction record={r} />;

function StoryCard({ r, onOpen }) {
  const tpl = storyTemplate(r.templateId);
  return <article className="sss-card" data-testid={`card-story-${r.id}`}>
    <div className="sss-card__art" aria-hidden="true" inert>
      <span className="sss-card__flag">Illustration only, not the approved output</span>
      {tpl ? <div className="sss-card__scale"><StoryTemplate id={r.templateId} data={{ doctorName: '', patientName: r.patient?.name || '', text: r.text, photos: [] }} /></div>
        : <blockquote className="spot-quote">{r.text}</blockquote>}
    </div>
    <div className="sss-card__meta">
      <h3>{r.patient?.name}</h3>
      <p className="spot-help">{r.category?.name} · {r.dosage} · {displayDate(r.date)}</p>
      <p className="sss-card__tpl"><span className="spc-badge spc-badge--approved"><span className="spc-badge__label">Marketing consent</span>Approved</span> {tpl?.name || 'Saved design'}</p>
      <p className="spot-help">The thumbnail is a summary illustration. View the saved design for the exact approved content and photos.</p>
      <DownloadCount count={r.downloads} />
      <div className="spc-row-actions"><ViewBtn r={r} onOpen={onOpen} /><EditBtn r={r} /><PdfButton id={r.id} available={r.editingAvailable} label="Download approved PDF" iconOnly /></div>
    </div>
  </article>;
}

/** Private: only the creating Doctor's currently approved, currently assigned stories. */
export default function SuccessStories() {
  const [view, setView] = useState('card');
  const [filters, setFilters] = useState(EMPTY);
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [unavailable, setUnavailable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const quietRefresh = useRef(false);
  const cats = useRemoteChoices(searchCategories);
  const [panel, setPanel] = useState(null);
  const today = kolkataDay();
  const badRange = filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo;
  useEffect(() => {
    const refresh = () => { quietRefresh.current = true; setAttempt((n) => n + 1); };
    window.addEventListener('doctor-download-recorded', refresh);
    return () => window.removeEventListener('doctor-download-recorded', refresh);
  }, []);

  useEffect(() => {
    if (badRange) { setLoading(false); return undefined; }
    const ctrl = new AbortController();
    if (!quietRefresh.current) setLoading(true);
    quietRefresh.current = false; setError(''); setUnavailable(false);
    listTestimonials({ categoryId: filters.category?.id, dosage: filters.dosage, dateFrom: filters.dateFrom, dateTo: filters.dateTo, successOnly: true, offset }, ctrl.signal)
      .then((d) => {
        if (ctrl.signal.aborted) return;
        if (!d.items.length && offset > 0 && d.total > 0) { setOffset(Math.max(0, Math.ceil(d.total / PAGE_SIZE) - 1) * PAGE_SIZE); return; }
        setData(d); setLoading(false);
      })
      .catch((e) => { if (!ctrl.signal.aborted) { setUnavailable(e?.code === 'spotlight_consent_unavailable'); setError(errorText(e, 'Success Stories could not be loaded.')); setLoading(false); } });
    return () => ctrl.abort();
  }, [filters, offset, attempt, badRange]);

  const set = (k, v) => { setFilters((f) => ({ ...f, [k]: v })); setOffset(0); };
  const filtered = Boolean(filters.category || filters.dosage || filters.dateFrom || filters.dateTo);
  const items = data?.items || [];
  const total = data?.total ?? 0;
  const page = Math.floor(offset / PAGE_SIZE) + 1, pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return <div className="spot">
    <div className="admin-page-head spot-head">
      <div><p className="spot-eyebrow">Customer Spotlight</p><h1 tabIndex={-1}>Success Stories</h1>
        <p className="admin-page-head__description">Testimonials your patients explicitly approved for marketing, in the exact design they reviewed. Visible only to you; nothing here is published.</p></div>
      <div className="admin-mr-head-actions mrw-actions">
        <button type="button" className="admin-button admin-button--secondary" disabled={loading} onClick={() => setAttempt((n) => n + 1)} data-testid="button-refresh-stories"><RotateCcw size={16} aria-hidden="true" /> Refresh</button>
      </div>
    </div>

    <DoctorFilterBar
      id="story-filters"
      activeCount={[filters.category, filters.dosage, filters.dateFrom, filters.dateTo].filter(Boolean).length}
      onClear={() => { setFilters(EMPTY); setOffset(0); }}
      clearLabel="Clear filters"
      clearTestId="button-clear-story-filters"
      right={
        <div className="spot-views" role="group" aria-label="View">
          {VIEWS.map(([k, l, Icon]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => setView(k)} data-testid={`button-story-view-${k}`}><Icon size={16} aria-hidden="true" /><span>{l}</span></button>)}
        </div>
      }
    >
      <section className="spot-toolbar spot-toolbar--inner" aria-label="Filters">
        <div className="spot-filter">
          <label className="spot-label" htmlFor="sss-f-category">Allergen Category</label>
          <SearchableControl id="sss-f-category" label="Allergen Category filter" value={filters.category?.id ?? ''} selectedLabel={filters.category?.name || ''}
            placeholder="All categories" choices={cats.items.map((c) => ({ value: c.id, label: c.name }))} onSearch={cats.search} loading={cats.loading}
            feedback={cats.error || (cats.loading ? 'Searching…' : '')}
            action={cats.error ? { label: 'Retry', run: cats.retry } : cats.cursor ? { label: 'Load more categories', run: cats.more, pending: cats.loading } : undefined}
            onChange={(id) => { const c = cats.items.find((x) => x.id === id); if (c) set('category', c); }} testId="filter-story-category" />
        </div>
        <div className="spot-filter">
          <label className="spot-label" htmlFor="sss-f-dosage">Type / Dosage</label>
          <SearchableControl id="sss-f-dosage" label="Dosage filter" value={filters.dosage} selectedLabel={filters.dosage || 'All dosages'}
            placeholder="All dosages" choices={[{ value: '', label: 'All dosages' }, ...DOSES.map((d) => ({ value: d, label: d }))]}
            onChange={(value) => set('dosage', value)} minimumMenuWidth={160} testId="filter-story-dosage" />
        </div>
        <div className="spot-filter">
          <label className="spot-label" htmlFor="sss-f-from">Testimonial date from</label>
          <input id="sss-f-from" type="date" className="spot-input" max={today} value={filters.dateFrom} onChange={(e) => set('dateFrom', e.target.value)} aria-invalid={Boolean(badRange)} data-testid="filter-story-from" />
        </div>
        <div className="spot-filter">
          <label className="spot-label" htmlFor="sss-f-to">to</label>
          <input id="sss-f-to" type="date" className="spot-input" max={today} value={filters.dateTo} onChange={(e) => set('dateTo', e.target.value)} aria-invalid={Boolean(badRange)} data-testid="filter-story-to" />
        </div>
        {filtered && <button type="button" className="admin-button admin-button--secondary" onClick={() => { setFilters(EMPTY); setOffset(0); }}>Clear filters</button>}
      </section>
    </DoctorFilterBar>
    {badRange && <p className="spot-err" role="alert">The start date must be on or before the end date.</p>}

    <p className="spot-count" role="status" data-testid="text-story-count">{loading ? 'Loading success stories…' : error || badRange ? '' :
      filtered ? `${total} of ${data?.unfilteredTotal ?? total} approved stories match` : `${total} approved stor${total === 1 ? 'y' : 'ies'}`}</p>
    <p className="spot-help">Downloads counts recorded initiations across designs and edits, not confirmed file saves. Earlier unrecorded downloads are not included.</p>

    {badRange ? null : loading ? <div className="sss-grid" aria-hidden="true">{[0, 1, 2].map((i) => <div key={i} className="sss-card spot-skel spot-shimmer" />)}</div>
      : error ? <section className={`spot-empty${unavailable ? '' : ' is-error'}`} role={unavailable ? 'status' : 'alert'}><h2>{unavailable ? 'Success Stories is unavailable until consent persistence is active' : 'Couldn’t load Success Stories'}</h2><p>{error}</p>
        <button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)} data-testid="button-retry-stories"><RotateCcw size={16} aria-hidden="true" /> Retry</button></section>
      : !items.length ? (filtered || (data?.unfilteredTotal ?? 0) > 0
        ? <section className="spot-empty" data-testid="empty-story-no-match"><h2>No approved stories match</h2><p>Try a different category, dosage or date range.</p>
          <button type="button" className="admin-button admin-button--secondary" onClick={() => { setFilters(EMPTY); setOffset(0); }}>Clear filters</button></section>
        : <section className="spot-empty" data-testid="empty-success-stories"><span className="spot-empty__mark" aria-hidden="true"><BookOpenText size={28} /></span>
          <h2>No approved stories yet</h2><p>A story appears here only after a patient explicitly approves the exact saved design through their emailed link. Pending, declined and unrequested testimonials stay out.</p></section>)
      : view === 'table' ? <div className="spot-table-wrap" tabIndex={0} role="region" aria-label="Success Stories table">
        <table className="spot-table spot-table--stories"><thead><tr>
          <th scope="col" className="spot-col-sr">Sr No.</th>
          <th scope="col" className="spot-col-patient">Patient</th>
          <th scope="col" className="spot-col-dosage">Dosage</th>
          <th scope="col" className="spot-col-cat">Allergen Category</th>
          <th scope="col" className="spot-col-date">Date</th>
          <th scope="col" className="spot-col-design">Design</th>
          <th scope="col" className="spot-col-quote">Testimonial</th>
          <th scope="col" className="spot-col-actions">Actions</th>
        </tr></thead>
          <tbody>{items.map((r, index) => <tr key={r.id} data-testid={`row-story-${r.id}`}>
            <td className="spot-col-sr">{offset + index + 1}</td>
            <td className="spot-col-patient"><strong>{r.patient?.name}</strong><br /><span className="spot-code">{r.patient?.code}</span></td>
            <td className="spot-col-dosage">{r.dosage}</td>
            <td className="spot-col-cat">{r.category?.name}</td>
            <td className="spot-col-date">{displayDate(r.date)}</td>
            <td className="spot-col-design">{storyTemplate(r.templateId)?.name || 'Saved design'}</td>
            <td className="spot-table__text spot-col-quote">{r.text}</td>
            <td className="spot-col-actions"><DownloadCount count={r.downloads} /><div className="spc-row-actions"><ViewBtn r={r} onOpen={setPanel} /><EditBtn r={r} /><PdfButton id={r.id} available={r.editingAvailable} label="Download approved PDF" iconOnly /></div></td>
          </tr>)}</tbody></table></div>
      : <div className="sss-grid">{items.map((r) => <StoryCard key={r.id} r={r} onOpen={setPanel} />)}</div>}

    {!error && !badRange && total > PAGE_SIZE && <nav className="spot-pager" aria-label="Pages">
      <button type="button" className="admin-button admin-button--secondary" disabled={offset === 0 || loading} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))} data-testid="button-story-prev">Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="admin-button admin-button--secondary" disabled={offset + PAGE_SIZE >= total || loading} onClick={() => setOffset(offset + PAGE_SIZE)} data-testid="button-story-next">Next</button>
    </nav>}
    {panel && <RecordPanel record={panel} onClose={() => setPanel(null)} onChanged={() => setAttempt((n) => n + 1)} />}
  </div>;
}
