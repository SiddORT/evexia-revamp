import { useEffect, useState } from 'react';
import Dialog from './Dialog.jsx';
import { useAdminDateFormatters } from './adminPreferences.js';
import { getInHouseStock, RESERVE_NOTE } from '../../services/inHouseStock.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import '../../inventoryServer.css';

export function InHouseFacts({ record, date, timestamp }) {
  const unit = record.unit || 'ml';
  const concentration = formatAllergenConcentration(record.concentration);
  const hasCategory = Boolean(record.categoryName);
  const hasBatch = Boolean(record.batch);
  const hasNotes = Boolean(record.notes);
  const hasReserveLocations = Boolean(record.locationBalances?.length);
  const reserveLocationsText = hasReserveLocations
    ? record.locationBalances.map((b) => `${b.locationName}: ${b.quantity} ${unit}`).join('; ')
    : 'No remaining reserve';

  const metadataRows = [
    { key: 'Location', value: record.locationName },
    { key: 'Batch', value: record.batch || 'Not recorded', empty: !hasBatch },
    ...(record.availableQuantity != null ? [
      { key: 'Remaining reserve', value: `${record.availableQuantity} ${unit}`, numeric: true },
      { key: 'Current reserve locations', value: reserveLocationsText, empty: !hasReserveLocations, numeric: hasReserveLocations },
    ] : []),
    ...(record.actor ? [
      { key: 'Recorded by', value: record.actor },
      { key: 'Recorded', value: timestamp(record.createdAt), numeric: true },
    ] : []),
  ];

  return (
    <div className="inhouse-facts">
      <section className="inhouse-facts__summary" aria-label="Primary stock details">
        <dl className="inhouse-facts__identity">
          <div className="inhouse-facts__allergen">
            <dt>Allergen</dt>
            <dd data-testid="text-in-house-allergen">{record.allergenName}</dd>
          </div>
          <div className="inhouse-facts__category">
            <dt>Category</dt>
            <dd className={hasCategory ? undefined : 'inhouse-facts__empty'} data-testid="text-in-house-category">
              {record.categoryName || 'Uncategorised'}
            </dd>
          </div>
        </dl>
        <dl className="inhouse-facts__metrics">
          <div>
            <dt>Concentration</dt>
            <dd className={concentration ? 'inhouse-facts__num' : 'inhouse-facts__empty'} data-testid="text-in-house-concentration">
              {concentration || 'Unavailable'}
            </dd>
          </div>
          <div>
            <dt>Original recorded quantity</dt>
            <dd className="inhouse-facts__num" data-testid="text-in-house-original-recorded-quantity">
              {`${record.quantity} ${unit}`}
            </dd>
          </div>
          <div>
            <dt>Expiry</dt>
            <dd className="inhouse-facts__num" data-testid="text-in-house-expiry">
              {date(record.expiryDate)}
              {record.expired && <> <strong className="mr-form__error inhouse-facts__expired">Expired</strong></>}
            </dd>
          </div>
        </dl>
      </section>

      <dl className="inhouse-facts__grid">
        {metadataRows.map(({ key, value, empty, numeric }) => {
          const classes = [numeric ? 'inhouse-facts__num' : '', empty ? 'inhouse-facts__empty' : ''].filter(Boolean).join(' ') || undefined;
          return (
            <div key={key}>
              <dt>{key}</dt>
              <dd className={classes} data-testid={`text-in-house-${key.toLowerCase().replace(/\s+/g, '-')}`}>{value}</dd>
            </div>
          );
        })}
      </dl>

      <dl className="inhouse-facts__notes">
        <div>
          <dt>Notes</dt>
          <dd className={hasNotes ? undefined : 'inhouse-facts__empty'} data-testid="text-in-house-notes">
            {record.notes || 'None'}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export default function InHouseStockDialog({ id, initial, onClose }) {
  const { date, timestamp } = useAdminDateFormatters();
  const [record, setRecord] = useState(initial || null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (initial && tick === 0) return undefined;
    const c = new AbortController(); setError('');
    getInHouseStock(id, c.signal).then(setRecord).catch((e) => { if (!c.signal.aborted) setError(e.message || 'Details could not be loaded.'); });
    return () => c.abort();
  }, [id, initial, tick]);
  return <Dialog className="inhouse-detail-dialog" eyebrow="Inventory / In-house stock" title={record ? record.allergenName : 'In-house stock entry'} description={RESERVE_NOTE} onClose={onClose}
    footer={<button type="button" className="admin-button admin-button--secondary" onClick={onClose} data-testid="button-close-in-house">Close</button>}>
    <div className="inhouse-detail-dialog__content">
      {error ? <div className="admin-empty" role="alert"><strong>Details could not be loaded</strong><p>{error}</p><button type="button" className="admin-button" onClick={() => setTick((t) => t + 1)}>Try again</button></div>
        : record ? <InHouseFacts record={record} date={date} timestamp={timestamp} /> : <p role="status">Loading details…</p>}
    </div>
  </Dialog>;
}
