import { money, parseAmount, SUBORDER_BASIS } from '../../services/serverImmunotherapy.js';
import {
  computeGstMinor,
  discountInputError,
  parseMinorDecimal,
} from '../../services/immunotherapyFinancials.js';
import InfoDisclosure from '../admin/InfoDisclosure.jsx';
import './financialBreakdown.css';

function shortRecordedDate(iso) {
  if (!iso || typeof iso !== 'string') return '';
  const day = iso.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : iso;
}

export function commercialLines(groups = [], pricingBasis = SUBORDER_BASIS) {
  if (!Array.isArray(groups) || !groups.length) return [];
  if (pricingBasis === SUBORDER_BASIS) {
    return groups.map((g, gi) => ({
      key: g.id || `sub-${gi}`,
      label: /^BOT-/.test(g.id) ? `SUB ${gi + 1}` : (g.id || `SUB ${gi + 1}`),
      amount: parseAmount(g.mrp),
    }));
  }
  if (pricingBasis === 'legacy_bottle_mrp') {
    return groups.map((g, gi) => ({
      key: g.id || `legacy-${gi}`,
      label: `${g.id || `Bottle ${gi + 1}`} (historical)`,
      amount: parseAmount(g.mrp),
    }));
  }
  return groups.flatMap((g, gi) => (g.items || []).map((item, ii) => ({
    key: `${g.id || gi}-${item.allergenId || ii}`,
    label: item.suborderId || 'Pending save',
    amount: parseAmount(item.rate),
  })));
}

function formatAmountCell(value, fallback = '—') {
  const minor = typeof value === 'bigint' ? value : parseAmount(value);
  return minor === null ? <span className="imm-fb__muted">{fallback}</span> : money(minor);
}

export function SavedFinancialBreakdown({ order = null, evidence }) {
  const lines = order ? commercialLines(order.groups, order.pricingBasis || 'legacy_bottle_mrp') : [];
  const showTaxable = Boolean(
    evidence?.taxableAmount && evidence.taxableAmount !== evidence.preDiscountAmount,
  );

  return (
    <section aria-label="Saved financial breakdown" className="imm-fb imm-fb--summary" data-testid="section-imm-saved-financial">
      <div className="imm-fb__head">
        <InfoDisclosure
          id="imm-saved-commercial-info"
          title="Financial breakdown"
          testId="button-imm-saved-commercial-info"
          text="Recorded commercial breakdown for this saved order. Final payable = Subtotal + Applicable GST − Discount."
        >
          <h2>Financial breakdown</h2>
        </InfoDisclosure>
        <span className={`imm-fb__badge${evidence ? ' imm-fb__badge--saved' : ''}`}>
          {evidence ? 'Saved' : 'Not recorded'}
        </span>
      </div>

      {!evidence ? (
        <p className="imm-fb__empty">Not recorded — uses SUB MRP total.</p>
      ) : (
        <>
          <table className="imm-fb__table" aria-label="Saved commercial breakdown">
            <tbody>
              {lines.map((line) => (
                <tr key={line.key} className="imm-fb__row imm-fb__row--sub">
                  <th scope="row">{line.label}</th>
                  <td>{formatAmountCell(line.amount, 'Awaiting pricing')}</td>
                </tr>
              ))}
              <tr
                className={`imm-fb__row imm-fb__row--subtotal${lines.length ? ' imm-fb__row--divider' : ''}`}
                data-testid="card-imm-saved-financial-preDiscountAmount"
              >
                <th scope="row">SUB MRP subtotal</th>
                <td>{formatAmountCell(evidence.preDiscountAmount)}</td>
              </tr>
              {showTaxable && (
                <tr className="imm-fb__row" data-testid="card-imm-saved-financial-taxableAmount">
                  <th scope="row">Taxable amount</th>
                  <td>{formatAmountCell(evidence.taxableAmount)}</td>
                </tr>
              )}
              <tr className="imm-fb__row" data-testid="card-imm-saved-financial-gstAmount">
                <th scope="row">Applicable GST</th>
                <td>{formatAmountCell(evidence.gstAmount)}</td>
              </tr>
              <tr className="imm-fb__row" data-testid="card-imm-saved-financial-discountAmount">
                <th scope="row">Discount</th>
                <td>{formatAmountCell(evidence.discountAmount)}</td>
              </tr>
              <tr
                className="imm-fb__row imm-fb__row--payable"
                data-testid="card-imm-saved-financial-finalPayable"
              >
                <th scope="row">Final payable</th>
                <td>{formatAmountCell(evidence.finalPayable)}</td>
              </tr>
            </tbody>
          </table>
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
  lines = [],
  breakdown = null,
  value = null,
  saved = null,
  total = null,
  gst = null,
  subtotalChanged = false,
  disabled = false,
  onDiscountChange,
  onReset,
  error = '',
}) {
  const isEdited = Boolean(value || (saved && subtotalChanged));
  const isSaved = Boolean(saved && !value && !subtotalChanged);
  const isPrefilled = Boolean(!saved && !value && breakdown && total !== null && gst?.rate);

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

  const savedMatchesCurrentRate = Boolean(
    saved
    && !subtotalChanged
    && gst?.rate
    && parseMinorDecimal(saved.preDiscountAmount) !== null
    && computeGstMinor(parseMinorDecimal(saved.preDiscountAmount), gst.rate) === parseMinorDecimal(saved.gstAmount),
  );
  const showGstPercent = Boolean(gst?.rateLabel && (!saved || subtotalChanged || savedMatchesCurrentRate));
  const gstRowLabel = showGstPercent ? `Applicable GST (${gst.rateLabel})` : 'Applicable GST';

  const liveError = discountInputError(breakdown);
  const activeError = liveError || error;

  const infoParts = [
    'SUB MRP subtotal, Applicable GST, and Final payable are calculated automatically. Final payable = Subtotal + Applicable GST − Discount.',
  ];
  if (gst?.rateLabel) {
    infoParts.push(
      gst.applicableFrom
        ? `GST Settings rate: ${gst.rateLabel} (effective from ${gst.applicableFrom}).`
        : `GST Settings rate: ${gst.rateLabel}.`,
    );
  } else if (gst?.requiresConfirmation) {
    infoParts.push('GST Settings require confirmation before tax can be calculated.');
  } else if (gst?.unavailable) {
    infoParts.push('GST Settings could not be loaded. Use Retry GST.');
  }

  const gstMinor = parseAmount(breakdown?.gstAmount);
  const finalMinor = parseAmount(breakdown?.finalPayable);
  const subtotalValue = breakdown?.preDiscountAmount ? parseAmount(breakdown.preDiscountAmount) : total;

  const renderGstValue = () => {
    if (gstMinor !== null) return money(gstMinor);
    if (total === null) return <span className="imm-fb__muted">Awaiting pricing</span>;
    if (gst?.loading) return <span className="imm-fb__muted">Loading…</span>;
    if (gst?.requiresConfirmation) return <span className="imm-fb__warn">Unconfirmed</span>;
    if (gst?.unavailable) return <span className="imm-fb__warn">Unavailable</span>;
    return <span className="imm-fb__muted">—</span>;
  };

  const renderFinalValue = () => {
    if (finalMinor !== null && !liveError) return money(finalMinor);
    if (liveError) return <span className="imm-fb__warn">Invalid</span>;
    if (total === null) return <span className="imm-fb__muted">Awaiting pricing</span>;
    return <span className="imm-fb__muted">—</span>;
  };

  const footerMeta = isSaved && saved?.recordedAt ? `Saved ${shortRecordedDate(saved.recordedAt)}` : '';
  const showFooter = Boolean(footerMeta || gst?.canRetry || (value && onReset));

  return (
    <section
      aria-labelledby="imm-financialBreakdown"
      className="imm-fb"
      data-testid="section-imm-financial-breakdown"
    >
      <div className="imm-fb__head">
        <InfoDisclosure
          id="imm-commercial-info"
          title="Pricing calculation"
          testId="button-imm-commercial-info"
          text={infoParts.join(' ')}
        >
          <h2 id="imm-financialBreakdown" tabIndex={-1}>Pricing</h2>
        </InfoDisclosure>
        <span className={`imm-fb__badge${statusClass}`} data-testid="status-imm-financial-state">
          {statusLabel}
        </span>
      </div>

      <table className="imm-fb__table" aria-label="Commercial breakdown">
        <tbody>
          {lines.map((line) => (
            <tr key={line.key} className="imm-fb__row imm-fb__row--sub">
              <th scope="row">{line.label}</th>
              <td>{formatAmountCell(line.amount, 'Awaiting pricing')}</td>
            </tr>
          ))}
          <tr className={`imm-fb__row imm-fb__row--subtotal${lines.length ? ' imm-fb__row--divider' : ''}`}>
            <th scope="row">SUB MRP subtotal</th>
            <td data-testid="text-imm-total">{formatAmountCell(subtotalValue, 'Awaiting pricing')}</td>
          </tr>
          <tr className="imm-fb__row" data-testid="row-imm-financial-gstAmount">
            <th scope="row" data-testid="label-imm-gst">{gstRowLabel}</th>
            <td data-testid="text-imm-financial-gstAmount">{renderGstValue()}</td>
          </tr>
          <tr
            className={`imm-fb__row imm-fb__row--discount${activeError ? ' imm-fb__row--error' : ''}`}
            data-testid="row-imm-financial-discountAmount"
          >
            <th scope="row">
              <label className="imm-fb__input-label" htmlFor="imm-fin-discountAmount">Discount</label>
            </th>
            <td>
              <div className="imm-fb__input-wrap">
                <span className="imm-fb__currency" aria-hidden="true">₹</span>
                <input
                  id="imm-fin-discountAmount"
                  className="imm-fb__input"
                  type="text"
                  inputMode="decimal"
                  maxLength={14}
                  placeholder="0.00"
                  value={breakdown?.discountAmount ?? ''}
                  disabled={disabled || total === null}
                  aria-describedby={activeError ? 'imm-financial-error' : undefined}
                  aria-invalid={Boolean(activeError)}
                  data-testid="input-imm-financial-discountAmount"
                  onChange={(event) => onDiscountChange(event.target.value)}
                />
              </div>
            </td>
          </tr>
          <tr className="imm-fb__row imm-fb__row--payable" data-testid="row-imm-financial-finalPayable">
            <th scope="row">Final payable</th>
            <td data-testid="text-imm-financial-finalPayable">{renderFinalValue()}</td>
          </tr>
        </tbody>
      </table>

      {activeError && (
        <p className="imm-error" role="alert" id="imm-financial-error" data-testid="error-imm-financial">
          {activeError}
        </p>
      )}

      {showFooter && (
        <div className="imm-fb__footer">
          <span>{footerMeta}</span>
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
            {value && onReset && (
              <button
                type="button"
                className="imm-link-btn"
                disabled={disabled}
                data-testid="button-imm-reset-breakdown"
                onClick={onReset}
              >
                {saved ? 'Discard edits' : 'Reset discount'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
