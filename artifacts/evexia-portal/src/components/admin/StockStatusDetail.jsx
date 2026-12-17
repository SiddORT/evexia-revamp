import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ChevronDown, Hash, History, Info, Layers } from 'lucide-react';
import DataTable from './DataTable.jsx';
import TablePagination from './TablePagination.jsx';
import ComboProvenance from './ComboProvenance.jsx';
import {
  concentrationLabel,
  dayEndExclusiveISO,
  dayStartISO,
  isDilutedLot,
  isReserveLine,
  lotOriginLabel,
  STOCK_QUANTITY_SCOPE,
  stockHistory,
} from '../../services/serverInventory.js';
import { useAdminDateFormatters } from './adminPreferences.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { groupStockLots, hasRemainingQuantity } from '../../services/stockLotPresentation.js';

function shortLotOriginLabel(lot) {
  if (isReserveLine(lot)) return 'In-house reserve';
  if (isDilutedLot(lot)) return 'In-house dilution';
  if (lot.source === 'adjustment') return 'Manual adjustment';
  if (lot.source === 'opening') return 'Opening stock';
  return lot.receiptNumber || (lot.itemKind === 'combo' ? 'Assembled combo' : 'Receipt unavailable');
}

function postingSourceMeta(row) {
  if (row.source?.startsWith('adjustment:')) return { label: 'Manual adjustment', tone: 'adjustment' };
  if (row.source?.startsWith('opening:')) return { label: 'Opening stock', tone: 'opening' };
  if (row.movementId) return { label: 'Transfer / allocation', tone: 'transfer' };
  if (row.source?.startsWith('assembly:')) {
    return row.delta?.startsWith('-')
      ? { label: 'Assembly consumption', tone: 'assembly' }
      : { label: 'Assembly output', tone: 'assembly' };
  }
  return { label: 'Receipt', tone: 'receipt' };
}

function formatDelta(delta) {
  const text = String(delta ?? '').trim();
  if (!text) return { text: '—', tone: 'neutral' };
  if (text.startsWith('-')) return { text, tone: 'negative' };
  if (text.startsWith('+')) return { text, tone: 'positive' };
  const numeric = Number(text);
  if (!Number.isNaN(numeric) && numeric > 0) return { text: `+${text}`, tone: 'positive' };
  return { text, tone: 'neutral' };
}

export default function StockStatusDetail({ row, asOf, coverage }) {
  const can = useResourceActions('stock_status');
  const { date: displayDate, timestamp } = useAdminDateFormatters();
  const [activeTab, setActiveTab] = useState('lots');
  const [showRefs, setShowRefs] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [state, setState] = useState({ items: [], filtered: 0, scope: '', loading: true, error: '' });
  const [tick, setTick] = useState(0);
  const lotsTabRef = useRef(null);
  const historyTabRef = useRef(null);
  const badRange = Boolean(from && to && from > to);

  useEffect(() => {
    if (badRange || !can.history) return undefined;
    const controller = new AbortController();
    let current = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    stockHistory(row.productId, { from_date: from ? dayStartISO(from) : '', to_date: to ? dayEndExclusiveISO(to) : '', offset: (page - 1) * pageSize, limit: pageSize }, controller.signal)
      .then((d) => { if (current) setState({ items: d.items || [], filtered: d.filtered ?? 0, scope: d.scope || '', loading: false, error: '' }); })
      .catch((e) => { if (current && !controller.signal.aborted) setState((s) => ({ ...s, items: [], loading: false, error: e.message || 'History could not be loaded.' })); });
    return () => { current = false; controller.abort(); };
  }, [row.productId, from, to, page, pageSize, tick, badRange, can.history]);

  const lots = useMemo(() => groupStockLots(row.physicalLots), [row.physicalLots]);
  const lotById = useMemo(() => new Map(lots.filter((g) => g.lot.lotId).map((g) => [g.lot.lotId, g.lot])), [lots]);
  const locationById = useMemo(() => new Map((row.physicalLots || []).filter((l) => l.locationId && l.locationName).map((l) => [l.locationId, l.locationName])), [row.physicalLots]);
  const pageCount = Math.max(1, Math.ceil(state.filtered / pageSize));
  const unit = row.unit || 'Unit unavailable';
  const showUnknownExpiry = hasRemainingQuantity(row.unknownExpiryOpeningQuantity);

  const handleTabKeyDown = (event) => {
    const tabs = ['lots', 'history'];
    const currentIndex = tabs.indexOf(activeTab);
    let nextIndex = -1;
    if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = tabs.length - 1;
    if (nextIndex === -1) return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    setActiveTab(nextTab);
    (nextTab === 'lots' ? lotsTabRef : historyTabRef).current?.focus();
  };

  const columns = [
    { key: 'd', label: 'Posted', render: (r) => <span className="stock-history__date">{timestamp(r.at)}</span> },
    {
      key: 'lot',
      label: 'Lot',
      render: (r) => {
        const matched = lotById.get(r.lotId);
        const lotLabel = matched
          ? (matched.batchNo || (matched.source === 'opening' ? 'Opening stock lot' : 'Batch unavailable'))
          : 'Lot name unavailable';
        return (
          <div className="stock-history__cell">
            <span className="stock-history__primary" title={r.lotId || undefined}>{lotLabel}</span>
            {matched && <span className="stock-history__secondary">{shortLotOriginLabel(matched)}</span>}
            {showRefs && r.lotId && (
              <span className="stock-history__ref inv-mono">
                ID: {r.lotId}
                {matched ? ` · ${lotOriginLabel(matched)}` : ''}
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'loc',
      label: 'Location',
      render: (r) => {
        if (!r.locationId) return <span className="stock-history__muted">Unallocated</span>;
        const name = locationById.get(r.locationId) || 'Name unavailable';
        return (
          <div className="stock-history__cell">
            <span className="stock-history__primary" title={r.locationId}>{name}</span>
            {showRefs && <span className="stock-history__ref inv-mono">ID: {r.locationId}</span>}
          </div>
        );
      },
    },
    {
      key: 'dl',
      label: 'Change',
      render: (r) => {
        const { text, tone } = formatDelta(r.delta);
        return <span className={`stock-delta stock-delta--${tone} inv-mono`}>{text}</span>;
      },
    },
    {
      key: 'ba',
      label: 'Before / After',
      render: (r) => <span className="stock-history__balance inv-mono">{r.before} → {r.after}</span>,
    },
    { key: 'a', label: 'Actor', render: (r) => <span className="stock-history__actor">{r.actor}</span> },
    {
      key: 's',
      label: 'Source',
      render: (r) => {
        const { label, tone } = postingSourceMeta(r);
        return <span className={`stock-source-badge stock-source-badge--${tone}`}>{label}</span>;
      },
    },
  ];

  return (
    <div className="stock-detail-stack" aria-label="Product stock details">
      <section className="admin-panel stock-detail stock-overview" aria-labelledby="stock-overview-heading">
        <div className="stock-overview__head">
          <h2 id="stock-overview-heading" className="stock-overview__title">Stock Overview</h2>
        </div>

        <div className="stock-metrics">
          <article className="stock-metric-card stock-metric-card--primary">
            <span className="stock-metric-card__label">Total Physical Stock</span>
            <strong className="stock-metric-card__value inv-mono">
              {row.physicalQuantity} <span className="stock-metric-card__unit">{unit}</span>
            </strong>
            <span className="stock-metric-card__sub">
              {asOf ? `As of ${timestamp(asOf)}` : 'Current on-hand snapshot'}
            </span>
          </article>

          <article className="stock-metric-card stock-metric-card--usable">
            <span className="stock-metric-card__label">Usable Stock</span>
            <strong className="stock-metric-card__value inv-mono">
              {row.quantity} <span className="stock-metric-card__unit">{unit}</span>
            </strong>
            <span className="stock-metric-card__sub">Available for allocation and issue</span>
          </article>

          <article className="stock-metric-card stock-metric-card--unallocated">
            <span className="stock-metric-card__label">Unallocated Stock</span>
            <strong className="stock-metric-card__value inv-mono">
              {row.physicalUnallocatedQuantity} <span className="stock-metric-card__unit">{unit}</span>
            </strong>
            <span className="stock-metric-card__sub">Included in physical stock; assign before use</span>
          </article>

          {showUnknownExpiry && (
            <article className="stock-metric-card stock-metric-card--warning">
              <div className="stock-metric-card__label-row">
                <span className="stock-metric-card__label">Unknown-Expiry Opening Stock</span>
                <span className="stock-pill stock-pill--warning">Not usable</span>
              </div>
              <strong className="stock-metric-card__value inv-mono">
                {row.unknownExpiryOpeningQuantity} <span className="stock-metric-card__unit">{unit}</span>
              </strong>
              <span className="stock-metric-card__sub">Physical balance only; cannot be issued or consumed</span>
            </article>
          )}
        </div>

        <p className="stock-overview__note">
          <Info size={14} aria-hidden="true" />
          <span>Physical stock includes usable stock and any unallocated or unknown-expiry opening balances. Allergen stock becomes unusable on its expiry date (Asia/Kolkata).</span>
        </p>

        <details className="stock-tech-disclosure">
          <summary>
            <span>Technical details &amp; snapshot coverage</span>
            <ChevronDown size={15} aria-hidden="true" />
          </summary>
          <div className="stock-tech-disclosure__body">
            <dl className="stock-tech-disclosure__grid">
              <div>
                <dt>Product reference</dt>
                <dd className="inv-mono">{row.productId}</dd>
              </div>
              {coverage && (
                <>
                  <div>
                    <dt>Openings coverage</dt>
                    <dd>{coverage.openings || 'Coverage unavailable'}</dd>
                  </div>
                  <div>
                    <dt>Sales coverage</dt>
                    <dd>{coverage.sales || 'Coverage unavailable'}</dd>
                  </div>
                </>
              )}
            </dl>
            {coverage?.contract && <p className="stock-tech-disclosure__text">{coverage.contract}</p>}
            <p className="stock-tech-disclosure__text">{STOCK_QUANTITY_SCOPE}</p>
            <p className="stock-tech-disclosure__text">History date filters do not change the current on-hand quantity above.</p>
          </div>
        </details>
      </section>

      <section className="admin-panel stock-detail stock-workspace" aria-label="Lots and posting history">
        <div className="stock-detail__bar">
          <div className="stock-tabs" role="tablist" aria-label="Stock detail views" onKeyDown={handleTabKeyDown}>
            <button
              ref={lotsTabRef}
              id="stock-tab-lots"
              type="button"
              role="tab"
              className="stock-tab"
              aria-selected={activeTab === 'lots'}
              aria-controls="stock-panel-lots"
              tabIndex={activeTab === 'lots' ? 0 : -1}
              onClick={() => setActiveTab('lots')}
              data-testid="tab-stock-lots"
            >
              <Layers size={15} aria-hidden="true" />
              <span>Lots on hand</span>
              <span className="stock-tab__count">{lots.length}</span>
            </button>
            <button
              ref={historyTabRef}
              id="stock-tab-history"
              type="button"
              role="tab"
              className="stock-tab"
              aria-selected={activeTab === 'history'}
              aria-controls="stock-panel-history"
              tabIndex={activeTab === 'history' ? 0 : -1}
              onClick={() => setActiveTab('history')}
              data-testid="tab-stock-history"
            >
              <History size={15} aria-hidden="true" />
              <span>Posting history</span>
            </button>
          </div>
        </div>

        {activeTab === 'lots' && (
          <div id="stock-panel-lots" role="tabpanel" aria-labelledby="stock-tab-lots" className="stock-tabpanel">
            <div className="stock-lots">
              {lots.length ? (
                <ul className="stock-lots__list" aria-label="Lots on hand">
                  {lots.map((group) => (
                    <LotCard key={group.key} group={group} fallbackUnit={row.unit} itemKind={row.itemKind} displayDate={displayDate} />
                  ))}
                </ul>
              ) : (
                <div className="admin-empty">
                  <strong>No displayed physical lots</strong>
                  <p>No usable stock or unknown-expiry opening balance is included in this snapshot. Other unusable allergen stock is excluded.</p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <div id="stock-panel-history" role="tabpanel" aria-labelledby="stock-tab-history" className="stock-tabpanel">
            {can.history ? (
              <>
                <div className="stock-history-toolbar">
                  <div className="stock-history-toolbar__dates">
                    <label className="stock-field stock-field--inline">
                      <span>From (UTC)</span>
                      <input type="date" className="admin-input" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1); }} data-testid="input-stock-history-from" />
                    </label>
                    <label className="stock-field stock-field--inline">
                      <span>To (UTC)</span>
                      <input type="date" className="admin-input" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1); }} data-testid="input-stock-history-to" />
                    </label>
                    {(from || to) && (
                      <button type="button" className="admin-button admin-button--secondary" onClick={() => { setFrom(''); setTo(''); setPage(1); }}>
                        All periods
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    className={`admin-button admin-button--secondary stock-refs-toggle${showRefs ? ' stock-refs-toggle--active' : ''}`}
                    aria-pressed={showRefs}
                    onClick={() => setShowRefs((v) => !v)}
                    data-testid="button-toggle-stock-history-refs"
                  >
                    <Hash size={14} aria-hidden="true" />
                    <span>{showRefs ? 'Hide references' : 'Show references'}</span>
                  </button>
                </div>

                {badRange && <div className="admin-feedback admin-feedback--error" role="alert">The start date must not be after the end date.</div>}
                {state.error && (
                  <div className="admin-feedback admin-feedback--error inv-banner" role="alert">
                    <p>{state.error}</p>
                    <button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((t) => t + 1)}>Retry</button>
                  </div>
                )}

                <div className="stock-history-table" aria-busy={state.loading}>
                  {state.loading ? (
                    <div className="admin-empty" role="status"><strong>Loading history…</strong></div>
                  ) : state.error || badRange ? null : state.items.length ? (
                    <DataTable columns={columns} rows={state.items} rowOffset={(page - 1) * pageSize} rowKey={(r) => r.id} label="Posting history" testIdPrefix="stock-history" />
                  ) : (
                    <div className="admin-empty">
                      <strong>No postings in this period</strong>
                      <p>Choose All periods to see every recorded posting.</p>
                    </div>
                  )}
                  {!state.loading && !state.error && !badRange && (
                    <TablePagination
                      page={Math.min(page, pageCount)}
                      pageCount={pageCount}
                      pageSize={pageSize}
                      filtered={state.filtered}
                      total={state.filtered}
                      label="postings"
                      onPageChange={setPage}
                      onPageSizeChange={(n) => { setPageSize(n); setPage(1); }}
                      testId="text-stock-history-count"
                    />
                  )}
                </div>

                {state.scope && (
                  <details className="stock-tech-disclosure stock-tech-disclosure--inline">
                    <summary>
                      <span>History coverage</span>
                      <ChevronDown size={15} aria-hidden="true" />
                    </summary>
                    <div className="stock-tech-disclosure__body">
                      <p className="stock-tech-disclosure__text">{state.scope}</p>
                    </div>
                  </details>
                )}
              </>
            ) : (
              <div className="admin-empty" role="status">
                <strong>Posting history restricted</strong>
                <p>View Stock History permission is required to read historical postings.</p>
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function LotCard({ group, fallbackUnit, itemKind, displayDate }) {
  const { lot: l, allocations } = group;
  const unit = l.unit || fallbackUnit || 'Unit unavailable';
  const originText = shortLotOriginLabel(l);
  const singleLocation = allocations.length === 1
    ? (l.locationId ? l.locationName || 'Name unavailable' : 'Unallocated')
    : null;

  return (
    <li className="stock-lot-card" data-testid={`row-stock-lot-${group.key}`}>
      <div className="stock-lot-card__head">
        <div className="stock-lot-card__identity">
          <h3 className="stock-lot-card__batch">{l.batchNo || 'Batch unavailable'}</h3>
          <span className="stock-pill stock-pill--neutral">{originText}</span>
        </div>
        <div className="stock-lot-card__qty">
          <span className="stock-lot-card__qty-label">Physical stock</span>
          <strong className="inv-mono">
            {group.quantity} <small>{unit}</small>
          </strong>
        </div>
      </div>

      <dl className="stock-lot-card__facts">
        <div>
          <dt>Expiry date</dt>
          <dd>{l.expiryDate ? displayDate(l.expiryDate) : 'Unavailable'}</dd>
        </div>
        <div>
          <dt>Concentration</dt>
          <dd>{concentrationLabel(l.resultingConcentration ?? l.concentration)}</dd>
        </div>
        <div className={allocations.length > 1 ? 'stock-lot-card__locations-fact' : undefined}>
          <dt>{allocations.length > 1 ? `Storage locations (${allocations.length})` : 'Storage location'}</dt>
          <dd>
            {singleLocation ? (
              singleLocation
            ) : (
              <ul className="stock-lot-card__location-chips">
                {allocations.map((a, i) => (
                  <li key={`${a.locationId || 'unallocated'}-${i}`}>
                    <span>{a.locationId ? a.locationName || 'Name unavailable' : 'Unallocated'}</span>
                    <strong className="inv-mono">{a.quantity ?? 'Unavailable'} {a.unit || unit}</strong>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
      </dl>

      {itemKind !== 'combo' && l.openingId && !l.expiryDate && (
        <p className="stock-lot-card__warning" role="note">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>Opening stock — expiry unknown; physical balance only, not usable. Historical batch and expiry dates have not been inferred.</span>
        </p>
      )}
      {(!group.complete || !l.lotId) && (
        <p className="stock-lot-card__warning" role="note">
          <AlertTriangle size={14} aria-hidden="true" />
          <span>{!group.complete ? 'Total unavailable; review saved allocation quantities.' : 'Lot identity unavailable; allocations shown separately.'}</span>
        </p>
      )}

      <details className="stock-lot-card__details">
        <summary>
          <span>Lot provenance &amp; technical details</span>
          <ChevronDown size={15} aria-hidden="true" />
        </summary>
        <div className="stock-lot-card__details-body">
          <dl className="stock-lot-card__tech-grid">
            <div><dt>Lot reference</dt><dd className="inv-mono">{l.lotId || 'Unavailable'}</dd></div>
            <div><dt>Origin</dt><dd>{lotOriginLabel(l)}</dd></div>
            <div><dt>Receipt</dt><dd>{l.receiptNumber || 'Unavailable'}</dd></div>
            {l.receiptId && <div><dt>Receipt reference</dt><dd className="inv-mono">{l.receiptId}</dd></div>}
            {l.originLocationName && <div><dt>Original location</dt><dd>{l.originLocationName}</dd></div>}
            {l.source === 'opening' && (
              <>
                <div><dt>Opening rate</dt><dd className="inv-mono">{l.unitRate ?? 'Unavailable'}</dd></div>
                <div><dt>Opening value</dt><dd className="inv-mono">{l.openingValue ?? 'Unavailable'}</dd></div>
              </>
            )}
          </dl>

          <div className="stock-lot-card__allocations-block">
            <h4>Location references &amp; quantities</h4>
            <ul className="stock-lot__allocations">
              {allocations.map((a, i) => (
                <li key={`${a.locationId || 'unallocated'}-${i}`}>
                  <span>
                    {a.locationId ? a.locationName || 'Location name unavailable' : 'Unallocated'}
                    {a.locationId && <span className="stock-sub inv-mono">Reference: {a.locationId}</span>}
                  </span>
                  <strong className="inv-mono">{a.quantity ?? 'Unavailable'} <small>{a.unit || unit}</small></strong>
                </li>
              ))}
            </ul>
          </div>

          {(l.recipe || l.sourceComponents || l.assemblyId) ? (
            <div className="stock-lot-card__combo">
              <ComboProvenance item={l} />
            </div>
          ) : itemKind === 'combo' ? (
            <p className="stock-lot-card__empty-note">No retained assembly details.</p>
          ) : null}
        </div>
      </details>
    </li>
  );
}
