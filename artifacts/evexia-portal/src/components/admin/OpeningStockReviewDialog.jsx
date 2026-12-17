import Dialog from './Dialog.jsx';
import OpeningPendingBanner from './OpeningPendingBanner.jsx';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import { locationLabel, money, valueMoney } from '../../services/openingStock.js';

function OpeningRecordFacts({ record, recordedDate, displayDate, muted = false }) {
  const isProduct = record.itemKind === 'combo';
  const concentrationText = record.concentration
    ? formatAllergenConcentration(record.concentration)
    : (isProduct ? 'Not applicable' : 'Not set');
  const hasConcentration = Boolean(record.concentration);
  const unitRateText = money(record.unitRate);
  const openingValueText = valueMoney(record.openingValue);
  const hasLocation = Boolean(record.location?.id);
  const hasBatch = Boolean(record.batchNo);
  const hasExpiry = Boolean(record.expiryDate);

  const metadataRows = [
    { key: 'Storage location', value: locationLabel(record.location), empty: !hasLocation },
    { key: 'Batch number', value: record.batchNo || 'Not set', empty: !hasBatch, mono: hasBatch },
    { key: 'Recorded date', value: displayDate(record.recordedDate || recordedDate), numeric: true },
    { key: 'Expiry', value: hasExpiry ? displayDate(record.expiryDate) : 'Unknown / unavailable', empty: !hasExpiry, numeric: hasExpiry },
  ];

  return (
    <div className={`opening-facts${muted ? ' opening-facts--before' : ''}`}>
      <section className="opening-facts__summary" aria-label="Primary opening stock details">
        <dl className="opening-facts__identity">
          <div className="opening-facts__item">
            <dt>Item</dt>
            <dd>{record.productName}</dd>
          </div>
          <div className="opening-facts__kind">
            <dt>Type</dt>
            <dd>{isProduct ? 'Product' : 'Allergen'}</dd>
          </div>
        </dl>
        <dl className="opening-facts__metrics">
          <div>
            <dt>Concentration</dt>
            <dd className={hasConcentration ? 'opening-facts__num' : 'opening-facts__empty'}>
              {concentrationText}
            </dd>
          </div>
          <div>
            <dt>Quantity</dt>
            <dd className="opening-facts__num">
              {`${record.quantity} ${record.unit}`}
            </dd>
          </div>
          <div>
            <dt>Unit rate</dt>
            <dd className={unitRateText === 'Not set' ? 'opening-facts__empty' : 'opening-facts__num'}>
              {unitRateText}
            </dd>
          </div>
          <div>
            <dt>Opening value</dt>
            <dd className={openingValueText === 'Not set' ? 'opening-facts__empty' : 'opening-facts__num'}>
              {openingValueText}
            </dd>
          </div>
        </dl>
      </section>

      <dl className="opening-facts__grid">
        {metadataRows.map(({ key, value, empty, numeric, mono }) => {
          const classes = [
            numeric ? 'opening-facts__num' : '',
            mono ? 'inv-mono opening-facts__num' : '',
            empty ? 'opening-facts__empty' : '',
          ].filter(Boolean).join(' ') || undefined;
          return (
            <div key={key}>
              <dt>{key}</dt>
              <dd className={classes}>{value}</dd>
            </div>
          );
        })}
      </dl>
    </div>
  );
}

export default function OpeningStockReviewDialog({
  review,
  displayDate,
  busy,
  blocked,
  message,
  tick,
  onResolvePending,
  onDismiss,
  onConfirm,
  returnFocusRef,
}) {
  const isEdit = Boolean(review.before);
  const multiRow = !isEdit && review.rows.length > 1;

  return (
    <Dialog
      className="opening-review-dialog"
      eyebrow="Masters / Opening stock"
      title="Review before committing"
      description={`Recorded ${displayDate(review.body.recordedDate)}. Values below are canonical as returned by the server.`}
      onClose={onDismiss}
      dismissDisabled={busy === 'save'}
      returnFocusRef={returnFocusRef}
      footer={
        <>
          <p className="opening-review-dialog__status" role="status">
            {busy === 'save'
              ? 'Saving…'
              : blocked
                ? 'Saving is blocked until the earlier outcome is checked.'
                : 'Nothing is saved until you confirm.'}
          </p>
          <div className="opening-review-dialog__buttons">
            <button
              type="button"
              className="admin-button admin-button--secondary"
              disabled={Boolean(busy)}
              onClick={onDismiss}
              data-testid="button-edit-opening"
            >
              Back to edit
            </button>
            <button
              type="button"
              className="admin-button"
              disabled={Boolean(busy) || blocked}
              onClick={onConfirm}
              data-testid="button-confirm-opening"
            >
              {busy === 'save' ? 'Saving…' : 'Confirm and save'}
            </button>
          </div>
        </>
      }
    >
      <div
        className="opening-review-dialog__content"
        role="region"
        aria-label="Reviewed opening stock details"
        tabIndex={0}
        data-testid="panel-opening-review"
      >
        {message && <div className="admin-feedback admin-feedback--error" role="alert">{message}</div>}
        {busy !== 'save' && <OpeningPendingBanner refreshSignal={tick} onResolved={onResolvePending} />}

        {isEdit ? (
          <>
            <section className="opening-review-section" aria-label="Before correction">
              <h3 className="opening-review-section__title">
                Before correction · revision {review.before.version}
              </h3>
              <OpeningRecordFacts
                record={review.before}
                recordedDate={review.before.recordedDate}
                displayDate={displayDate}
                muted
              />
            </section>

            <section className="opening-review-section" aria-label="After correction">
              <h3 className="opening-review-section__title">After correction</h3>
              {review.effect && <p className="opening-review-section__effect">{review.effect}</p>}
              {review.rows.map((row) => (
                <OpeningRecordFacts
                  key={row.rowId || row.id || 'after'}
                  record={row}
                  recordedDate={review.body.recordedDate}
                  displayDate={displayDate}
                />
              ))}
            </section>
          </>
        ) : (
          <div className="opening-review-list">
            {review.rows.map((row, index) => (
              <section
                key={row.rowId || index}
                className="opening-review-section"
                aria-label={multiRow ? `Opening stock item ${index + 1} of ${review.rows.length}` : 'Reviewed opening stock item'}
              >
                {multiRow && (
                  <h3 className="opening-review-section__title">
                    Item {index + 1} of {review.rows.length}
                  </h3>
                )}
                <OpeningRecordFacts
                  record={row}
                  recordedDate={review.body.recordedDate}
                  displayDate={displayDate}
                />
              </section>
            ))}
          </div>
        )}

        {review.summary && (
          <p className="opening-review-dialog__summary">
            {review.summary.records} record{review.summary.records === 1 ? '' : 's'}. {review.summary.scope}
          </p>
        )}
      </div>
    </Dialog>
  );
}
