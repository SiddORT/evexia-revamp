import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, History, Info, Layers, LayoutGrid, Search, Table2 } from 'lucide-react';
import DataTable from './DataTable.jsx';
import TablePagination from './TablePagination.jsx';
import MasterFilterReset from './MasterFilterReset.jsx';
import useTablePagination from '../../hooks/useTablePagination.js';
import {
  concentrationLabel,
  dayEndExclusiveISO,
  dayStartISO,
  isDilutedLot,
  isReserveLine,
  stockHistory,
} from '../../services/serverInventory.js';
import { useAdminDateFormatters, useAdminPreferences } from './adminPreferences.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import {
  batchRecordedDateInfo,
  groupStockLots,
  hasRemainingQuantity,
  lotRecordedDate,
  sortStockLotsByRecordedDate,
} from '../../services/stockLotPresentation.js';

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

export default function StockStatusDetail({ row, asOf }) {
  const can = useResourceActions('stock_status');
  const preferences = useAdminPreferences();
  const { date: displayDate, timestamp, timestampDate } = useAdminDateFormatters();
  const [activeTab, setActiveTab] = useState('lots');
  const [lotsView, setLotsView] = useState('table');
  const [lotsQuery, setLotsQuery] = useState('');
  const [historyQuery, setHistoryQuery] = useState('');
  const [appliedHistoryQuery, setAppliedHistoryQuery] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(5);
  const [state, setState] = useState({ items: [], filtered: 0, loading: true, error: '' });
  const [tick, setTick] = useState(0);
  const lotsTabRef = useRef(null);
  const historyTabRef = useRef(null);
  const isReserve = row.itemKind === 'in_house_reserve';
  const badRange = Boolean(from && to && from > to);

  useEffect(() => {
    const timer = setTimeout(() => setAppliedHistoryQuery(historyQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [historyQuery]);

  useEffect(() => {
    if (badRange || !can.history || isReserve) return undefined;
    const controller = new AbortController();
    let current = true;
    setState((s) => ({ ...s, loading: true, error: '' }));
    stockHistory(
      row.productId,
      {
        from_date: from ? dayStartISO(from) : '',
        to_date: to ? dayEndExclusiveISO(to) : '',
        query: appliedHistoryQuery,
        offset: (page - 1) * pageSize,
        limit: pageSize,
      },
      controller.signal,
    )
      .then((d) => {
        if (current) setState({ items: d.items || [], filtered: d.filtered ?? 0, loading: false, error: '' });
      })
      .catch((e) => {
        if (current && !controller.signal.aborted) {
          setState((s) => ({ ...s, items: [], loading: false, error: e.message || 'History could not be loaded.' }));
        }
      });
    return () => { current = false; controller.abort(); };
  }, [row.productId, from, to, appliedHistoryQuery, page, pageSize, tick, badRange, can.history, isReserve]);

  const lots = useMemo(
    () => sortStockLotsByRecordedDate(groupStockLots(row.physicalLots), preferences),
    [row.physicalLots, preferences],
  );
  const lotById = useMemo(() => new Map(lots.filter((g) => g.lot.lotId).map((g) => [g.lot.lotId, g.lot])), [lots]);
  const locationById = useMemo(() => new Map((row.physicalLots || []).filter((l) => l.locationId && l.locationName).map((l) => [l.locationId, l.locationName])), [row.physicalLots]);

  const filteredLots = useMemo(() => {
    const term = lotsQuery.trim().toLowerCase();
    if (!term) return lots;
    return lots.filter((group) => {
      const { lot: l, allocations } = group;
      const lotUnit = l.unit || row.unit || '';
      const locationNames = allocations.map((a) => (a.locationId ? a.locationName || 'Name unavailable' : 'Unallocated')).join(' ');
      const recordedDay = lotRecordedDate(l, preferences);
      const recordedInfo = batchRecordedDateInfo(l, { date: displayDate, timestampDate });
      const recordedText = recordedDay ? `${recordedDay} ${recordedInfo.label}` : recordedInfo.label;
      const expiryText = l.expiryDate ? `${l.expiryDate} ${displayDate(l.expiryDate)}` : 'Unavailable';
      const haystack = [
        l.batchNo || 'Batch unavailable',
        shortLotOriginLabel(l),
        recordedText,
        expiryText,
        concentrationLabel(l.resultingConcentration ?? l.concentration),
        locationNames,
        `${group.quantity} ${lotUnit}`,
      ].join(' ').toLowerCase();
      return haystack.includes(term);
    });
  }, [lots, lotsQuery, row.unit, preferences, displayDate, timestampDate]);

  const lotsPagination = useTablePagination(filteredLots);
  const pageCount = Math.max(1, Math.ceil(state.filtered / pageSize));
  const unit = row.unit || 'Unit unavailable';
  const showUnknownExpiry = hasRemainingQuantity(row.unknownExpiryOpeningQuantity);
  const hasHistoryFilters = Boolean(historyQuery.trim() || from || to);

  useEffect(() => {
    if (!state.loading && !state.error && page > pageCount) setPage(pageCount);
  }, [state.loading, state.error, page, pageCount]);

  const resetLotsFilters = () => {
    setLotsQuery('');
    lotsPagination.resetPage();
  };

  const resetHistoryFilters = () => {
    setHistoryQuery('');
    setAppliedHistoryQuery('');
    setFrom('');
    setTo('');
    setPage(1);
  };

  const handleTabKeyDown = (event) => {
    const tabs = isReserve ? ['lots'] : ['lots', 'history'];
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

  const lotColumns = [
    { key: 'sr', label: 'Sr. No.', render: (_g, index) => index + 1 },
    {
      key: 'batch',
      label: 'Batch',
      render: (group) => {
        const l = group.lot;
        const showUnknownExpiryNote = row.itemKind !== 'combo' && l.openingId && !l.expiryDate;
        const showIncompleteNote = !group.complete || !l.lotId;
        return (
          <div className="stock-lot-table__cell">
            <span className="stock-lot-table__batch">{l.batchNo || 'Batch unavailable'}</span>
            {showUnknownExpiryNote && (
              <span className="stock-lot-table__warning" role="note">
                <AlertTriangle size={12} aria-hidden="true" />
                <span>Opening stock — expiry unknown; physical balance only, not usable.</span>
              </span>
            )}
            {showIncompleteNote && (
              <span className="stock-lot-table__warning" role="note">
                <AlertTriangle size={12} aria-hidden="true" />
                <span>{!group.complete ? 'Total unavailable; review saved allocation quantities.' : 'Lot identity unavailable; allocations shown separately.'}</span>
              </span>
            )}
          </div>
        );
      },
    },
    {
      key: 'origin',
      label: 'Origin',
      render: (group) => <span className="stock-pill stock-pill--neutral">{shortLotOriginLabel(group.lot)}</span>,
    },
    {
      key: 'recorded',
      label: 'Recorded Date',
      render: (group) => batchRecordedDateInfo(group.lot, { date: displayDate, timestampDate }).label,
    },
    {
      key: 'expiry',
      label: 'Expiry Date',
      render: (group) => (group.lot.expiryDate ? displayDate(group.lot.expiryDate) : 'Unavailable'),
    },
    {
      key: 'concentration',
      label: 'Concentration',
      render: (group) => concentrationLabel(group.lot.resultingConcentration ?? group.lot.concentration),
    },
    {
      key: 'locations',
      label: 'Storage Location(s)',
      render: (group) => {
        const { lot: l, allocations } = group;
        const lotUnit = l.unit || row.unit || 'Unit unavailable';
        if (allocations.length === 1) {
          return l.locationId
            ? l.locationName || 'Name unavailable'
            : <span className="stock-history__muted">Unallocated</span>;
        }
        return (
          <ul className="stock-lot-table__locations">
            {allocations.map((a, i) => (
              <li key={`${a.locationId || 'unallocated'}-${i}`}>
                <span>{a.locationId ? a.locationName || 'Name unavailable' : 'Unallocated'}</span>
                <strong className="inv-mono">{a.quantity ?? 'Unavailable'} {a.unit || lotUnit}</strong>
              </li>
            ))}
          </ul>
        );
      },
    },
    {
      key: 'stock',
      label: 'Physical Stock',
      render: (group) => {
        const lotUnit = group.lot.unit || row.unit || 'Unit unavailable';
        return (
          <span className="stock-lot-table__qty inv-mono">
            {group.quantity} <small>{lotUnit}</small>
          </span>
        );
      },
    },
  ];

  const historyColumns = [
    { key: 'sr', label: 'Sr. No.', render: (_r, index) => index + 1 },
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
            <span className="stock-history__primary">{lotLabel}</span>
            {matched && <span className="stock-history__secondary">{shortLotOriginLabel(matched)}</span>}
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
        return <span className="stock-history__primary">{name}</span>;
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
            <div className="stock-metric-card__label-row">
              <span className="stock-metric-card__label">Usable Stock</span>
              {isReserve && <span className="stock-pill stock-pill--reserve">Reserve only</span>}
            </div>
            <strong className="stock-metric-card__value inv-mono">
              {row.quantity} <span className="stock-metric-card__unit">{unit}</span>
            </strong>
            <span className="stock-metric-card__sub">
              {isReserve ? 'Reserve only; not usable for orders or direct issue' : 'Available for allocation and issue'}
            </span>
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
          <span>{isReserve
            ? 'In-house concentrate reserves are physical stock only and cannot be allocated to orders or counted as usable inventory until diluted through Move Stocks. Concentrates become unusable on their expiry date (Asia/Kolkata).'
            : 'Physical stock includes usable stock and any unallocated or unknown-expiry opening balances. Allergen stock becomes unusable on its expiry date (Asia/Kolkata).'}</span>
        </p>
      </section>

      <section className="admin-panel stock-detail stock-workspace" aria-label={isReserve ? 'Reserve lots on hand' : 'Lots and posting history'}>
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
            {!isReserve && (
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
            )}
          </div>
        </div>

        {activeTab === 'lots' && (
          <div id="stock-panel-lots" role="tabpanel" aria-labelledby="stock-tab-lots" className="stock-tabpanel">
            <div className="stock-lots">
              {lots.length ? (
                <>
                  <div className="stock-detail-toolbar">
                    <div className="stock-detail-toolbar__controls">
                      <div className="admin-filter stock-detail-search">
                        <label htmlFor="stock-lots-search" className="sr-only">Search lots on hand</label>
                        <div className="admin-search">
                          <Search size={16} aria-hidden="true" />
                          <input
                            id="stock-lots-search"
                            type="search"
                            maxLength={200}
                            value={lotsQuery}
                            placeholder="Search batch, origin, recorded date, expiry, concentration or location"
                            onChange={(e) => { setLotsQuery(e.target.value); lotsPagination.resetPage(); }}
                            data-testid="input-stock-lots-search"
                          />
                        </div>
                      </div>
                      <div role="group" aria-label="Lots view" className="stock-view-toggle">
                        <button
                          type="button"
                          className={`admin-button admin-button--secondary${lotsView === 'table' ? ' stock-view-toggle__active' : ''}`}
                          aria-pressed={lotsView === 'table'}
                          onClick={() => setLotsView('table')}
                          data-testid="button-stock-lots-table"
                        >
                          <Table2 size={15} aria-hidden="true" /> Table
                        </button>
                        <button
                          type="button"
                          className={`admin-button admin-button--secondary${lotsView === 'cards' ? ' stock-view-toggle__active' : ''}`}
                          aria-pressed={lotsView === 'cards'}
                          onClick={() => setLotsView('cards')}
                          data-testid="button-stock-lots-cards"
                        >
                          <LayoutGrid size={15} aria-hidden="true" /> Cards
                        </button>
                      </div>
                    </div>
                    <MasterFilterReset disabled={!lotsQuery.trim()} onClick={resetLotsFilters} testId="button-reset-stock-lots-filters" />
                  </div>

                  {filteredLots.length ? (
                    lotsView === 'table' ? (
                      <div className="stock-lots-table-wrap">
                        <DataTable
                          columns={lotColumns}
                          rows={lotsPagination.pageRows}
                          rowOffset={lotsPagination.startIndex}
                          rowKey={(group) => group.key}
                          tableClassName="stock-lots-table"
                          label="Lots on hand"
                          testIdPrefix="stock-lot"
                        />
                      </div>
                    ) : (
                      <ul className="stock-lots__list" aria-label="Lots on hand">
                        {lotsPagination.pageRows.map((group) => (
                          <LotCard
                            key={group.key}
                            group={group}
                            fallbackUnit={row.unit}
                            itemKind={row.itemKind}
                            displayDate={displayDate}
                            timestampDate={timestampDate}
                          />
                        ))}
                      </ul>
                    )
                  ) : (
                    <div className="admin-empty" role="status">
                      <strong>No lots match this search</strong>
                      <p>Clear or change the search term to see all lots on hand.</p>
                      <button type="button" className="admin-button admin-button--secondary" onClick={resetLotsFilters}>Reset filters</button>
                    </div>
                  )}

                  <TablePagination
                    indicated
                    page={lotsPagination.page}
                    pageCount={lotsPagination.pageCount}
                    pageSize={lotsPagination.pageSize}
                    filtered={filteredLots.length}
                    total={lots.length}
                    label="lots"
                    onPageChange={lotsPagination.setPage}
                    onPageSizeChange={lotsPagination.setPageSize}
                    testId="text-stock-lots-count"
                  />
                </>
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
                <div className="stock-detail-toolbar stock-history-toolbar">
                  <div className="stock-detail-toolbar__controls stock-history-toolbar__controls">
                    <div className="admin-filter stock-detail-search">
                      <label htmlFor="stock-history-search">Search</label>
                      <div className="admin-search">
                        <Search size={16} aria-hidden="true" />
                        <input
                          id="stock-history-search"
                          type="search"
                          maxLength={200}
                          value={historyQuery}
                          placeholder="Search lot, origin, location, actor, source or change"
                          onChange={(e) => { setHistoryQuery(e.target.value); setPage(1); }}
                          data-testid="input-stock-history-search"
                        />
                      </div>
                    </div>
                    <div className="admin-filter stock-date-filter">
                      <label htmlFor="stock-history-from">From date</label>
                      <input
                        id="stock-history-from"
                        type="date"
                        className="admin-select"
                        value={from}
                        max={to || undefined}
                        onChange={(e) => { setFrom(e.target.value); setPage(1); }}
                        data-testid="input-stock-history-from"
                      />
                    </div>
                    <div className="admin-filter stock-date-filter">
                      <label htmlFor="stock-history-to">To date</label>
                      <input
                        id="stock-history-to"
                        type="date"
                        className="admin-select"
                        value={to}
                        min={from || undefined}
                        onChange={(e) => { setTo(e.target.value); setPage(1); }}
                        data-testid="input-stock-history-to"
                      />
                    </div>
                  </div>
                  <MasterFilterReset disabled={!hasHistoryFilters} onClick={resetHistoryFilters} testId="button-reset-stock-history-filters" />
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
                    <DataTable
                      columns={historyColumns}
                      rows={state.items}
                      rowOffset={(page - 1) * pageSize}
                      rowKey={(r) => r.id}
                      label="Posting history"
                      testIdPrefix="stock-history"
                    />
                  ) : (
                    <div className="admin-empty">
                      <strong>{hasHistoryFilters ? 'No postings match these filters' : 'No postings recorded'}</strong>
                      <p>{hasHistoryFilters ? 'Reset filters to see every recorded posting.' : 'No inventory postings have been recorded for this product yet.'}</p>
                      {hasHistoryFilters && (
                        <button type="button" className="admin-button admin-button--secondary" onClick={resetHistoryFilters}>Reset filters</button>
                      )}
                    </div>
                  )}
                  {!state.loading && !state.error && !badRange && (
                    <TablePagination
                      indicated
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

function LotCard({ group, fallbackUnit, itemKind, displayDate, timestampDate }) {
  const { lot: l, allocations } = group;
  const unit = l.unit || fallbackUnit || 'Unit unavailable';
  const originText = shortLotOriginLabel(l);
  const recordedInfo = batchRecordedDateInfo(l, { date: displayDate, timestampDate });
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
          <dt>Recorded date</dt>
          <dd>{recordedInfo.label}</dd>
        </div>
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
    </li>
  );
}
