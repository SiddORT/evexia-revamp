import { money, parseAmount } from '../../services/serverImmunotherapy.js';
import { FINANCIAL_FIELDS, recalculateBreakdownEdit } from '../../services/immunotherapyFinancials.js';
import './financialBreakdown.css';

function shortRecordedDate(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : iso;
}

export function SavedFinancialBreakdown({ evidence }) {
  return (
    <section aria-label="Saved financial breakdown" className="imm-fb imm-fb--summary">
      <div className="imm-fb__head">
        <h3>Financial breakdown</h3>
        <span className={`imm-fb__badge${evidence ? ' imm-fb__badge--saved' : ''}`}>
          {evidence ? 'Saved' : 'Not recorded'}
        </span>
      </div>
      {!evidence ? (
        <p className="imm-fb__empty">Not recorded — uses SUB MRP total.</p>
      ) : (
        <>
          <div className="imm-fb__grid">
            {FINANCIAL_FIELDS.map(([key, label]) => (
              <div
                key={key}
                className={`imm-fb__card${key === 'finalPayable' ? ' imm-fb__card--payable' : ''}`}
                data-testid={`card-imm-saved-financial-${key}`}
              >
                <span className="imm-fb__label">{label}</span>
                <span className="imm-fb__value">{money(parseAmount(evidence[key]))}</span>
              </div>
            ))}
          </div>
          {evidence.recordedAt && (
            <div className="imm-fb__footer">
              <span>Saved {shortRecordedDate(evidence.recordedAt)}</span>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function FinancialBreakdown({
  value,
  saved,
  prefilled = null,
  total,
  gst = null,
  subtotalChanged = false,
  disabled,
  onChange,
  error,
}) {
  const displayed = value || saved || prefilled || {};
  const isEdited = Boolean(value);
  const isSaved = Boolean(saved && !value);
  const isPrefilled = Boolean(!saved && !value && prefilled);

  const statusLabel = isEdited
    ? 'Edited'
    : isSaved
      ? 'Saved'
      : isPrefilled
        ? 'Rule prefill'
        : gst?.loading
          ? 'Loading GST…'
          : total === null
            ? 'Awaiting MRP'
            : 'Not recorded';

  const statusClass = isEdited
    ? ' imm-fb__badge--edited'
    : isSaved
      ? ' imm-fb__badge--saved'
      : isPrefilled
        ? ' imm-fb__badge--prefill'
        : '';

  const gstBadgeText = gst?.rateLabel
    ? gst.rateLabel
    : gst?.loading
      ? 'Loading…'
      : gst?.requiresConfirmation
        ? 'Unconfirmed'
        : gst?.unavailable
          ? 'Unavailable'
          : '';

  return (
    <section aria-labelledby="imm-financialBreakdown" className="imm-fb" data-testid="section-imm-financial-breakdown">
      <div className="imm-fb__head">
        <h3 id="imm-financialBreakdown" tabIndex={-1}>Financial breakdown</h3>
        <span className={`imm-fb__badge${statusClass}`} data-testid="status-imm-financial-state">{statusLabel}</span>
      </div>

      <div className="imm-fb__grid">
        {FINANCIAL_FIELDS.map(([key, label]) => {
          const isPayable = key === 'finalPayable';
          const isGst = key === 'gstAmount';
          return (
            <div
              key={key}
              className={`imm-fb__card${isPayable ? ' imm-fb__card--payable' : ''}${error ? ' imm-fb__card--error' : ''}`}
              data-testid={`card-imm-financial-${key}`}
            >
              <div className="imm-fb__label-row">
                <label className="imm-fb__label" htmlFor={`imm-fin-${key}`}>{label}</label>
                {isGst && gstBadgeText && (
                  <span
                    className={`imm-fb__rate${gst?.unavailable || gst?.requiresConfirmation ? ' imm-fb__rate--warn' : ''}`}
                    data-testid="badge-imm-gst-rate"
                  >
                    {gstBadgeText}
                  </span>
                )}
              </div>
              <div className="imm-fb__input-wrap">
                <span className="imm-fb__currency" aria-hidden="true">₹</span>
                <input
                  id={`imm-fin-${key}`}
                  className="imm-fb__input"
                  type="text"
                  inputMode="decimal"
                  maxLength={14}
                  placeholder="0.00"
                  value={displayed[key] ?? ''}
                  disabled={disabled}
                  aria-describedby={error ? 'imm-financial-error' : undefined}
                  aria-invalid={Boolean(error)}
                  data-testid={`input-imm-financial-${key}`}
                  onChange={(event) => onChange(recalculateBreakdownEdit(displayed, key, event.target.value))}
                />
              </div>
            </div>
          );
        })}
      </div>

      {error && <p className="imm-error" role="alert" id="imm-financial-error">{error}</p>}

      <div className="imm-fb__footer">
        <span>
          {subtotalChanged && isSaved
            ? 'SUB MRP changed — update breakdown'
            : isSaved && saved?.recordedAt
              ? `Saved ${shortRecordedDate(saved.recordedAt)}`
              : ''}
        </span>
        <div className="imm-fb__actions">
          {gst?.canRetry && (
            <button
              type="button"
              className="imm-link-btn"
              disabled={disabled}
              data-testid="button-imm-retry-gst"
              onClick={gst.retry}
            >
              Retry GST
            </button>
          )}
          {!disabled && isSaved && prefilled && (
            <button
              type="button"
              className="imm-link-btn"
              data-testid="button-imm-apply-rules"
              onClick={() => onChange(prefilled)}
            >
              Apply rule defaults
            </button>
          )}
          {value && (
            <button
              type="button"
              className="imm-link-btn"
              disabled={disabled}
              data-testid="button-imm-reset-breakdown"
              onClick={() => onChange(undefined)}
            >
              {saved ? 'Discard edits' : prefilled ? 'Reset to rules' : 'Clear'}
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
