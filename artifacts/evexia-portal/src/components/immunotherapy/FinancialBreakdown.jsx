import { money, parseAmount, SUBORDER_BASIS } from '../../services/serverImmunotherapy.js';
import {
  computeGstMinor,
  discountInputError,
  formatRatePercent,
  parseMinorDecimal,
  parseSignedMinorDecimal,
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

function formatSignedMoney(minor) {
  if (minor === null || minor === undefined) return null;
  if (minor === 0n) return money(0n);
  return minor > 0n ? `+${money(minor)}` : `-${money(-minor)}`;
}

function formatSignedAmountCell(value, fallback = '—') {
  const minor = typeof value === 'bigint' ? value : parseSignedMinorDecimal(value);
  return minor === null ? <span className="imm-fb__muted">{fallback}</span> : formatSignedMoney(minor);
}

function savedDiscountLabel(evidence) {
  if (!evidence?.discountType) return 'Discount';
  if (evidence.discountType === 'percent' && evidence.discountValue != null) {
    const pctLabel = formatRatePercent(evidence.discountValue) || `${evidence.discountValue}%`;
    return `Discount (${pctLabel})`;
  }
  return 'Discount (Flat)';
}

export function SavedFinancialBreakdown({ order = null, evidence }) {
  const lines = order ? commercialLines(order.groups, order.pricingBasis || 'legacy_bottle_mrp') : [];
  const showTaxable = Boolean(
    evidence?.taxableAmount && evidence.taxableAmount !== evidence.preDiscountAmount,
  );
  const hasRoundOff = Boolean(
    evidence && (evidence.lastAmount != null || evidence.roundOffAmount != null || evidence.roundOffEnabled != null),
  );

  return (
    <section aria-label="Saved financial breakdown" className="imm-fb imm-fb--summary" data-testid="section-imm-saved-financial">
      <div className="imm-fb__head">
        <InfoDisclosure
          id="imm-saved-commercial-info"
          title="Financial breakdown"
          testId="button-imm-saved-commercial-info"
          text="Recorded commercial breakdown for this saved order. Final payable = Subtotal + Applicable GST − Discount amount. Last amount = Final payable + Round off."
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
                <th scope="row">{savedDiscountLabel(evidence)}</th>
                <td>{formatAmountCell(evidence.discountAmount)}</td>
              </tr>
              <tr
                className={`imm-fb__row ${hasRoundOff ? 'imm-fb__row--subtotal' : 'imm-fb__row--payable'}`}
                data-testid="card-imm-saved-financial-finalPayable"
              >
                <th scope="row">Final payable</th>
                <td>{formatAmountCell(evidence.finalPayable)}</td>
              </tr>
              {hasRoundOff && (
                <>
                  <tr className="imm-fb__row" data-testid="card-imm-saved-financial-roundOff">
                    <th scope="row">Round off{evidence.roundOffEnabled === false ? ' (Off)' : ''}</th>
                    <td>{formatSignedAmountCell(evidence.roundOffAmount ?? '0.00')}</td>
                  </tr>
                  <tr
                    className="imm-fb__row imm-fb__row--payable"
                    data-testid="card-imm-saved-financial-lastAmount"
                  >
                    <th scope="row">Last amount</th>
                    <td>{formatAmountCell(evidence.lastAmount ?? evidence.finalPayable)}</td>
                  </tr>
                </>
              )}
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
  onDiscountTypeChange,
  onRoundOffChange,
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
    'SUB MRP subtotal, Applicable GST, Discount amount, Final payable, Round off, and Last amount are calculated automatically. Percentage discount applies to Subtotal + Applicable GST. Final payable = Subtotal + Applicable GST − Discount amount. Last amount = Final payable + Round off.',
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

  const discountType = breakdown?.discountType === 'percent' ? 'percent' : 'flat';
  const discountValue = breakdown?.discountValue !== undefined
    ? breakdown.discountValue
    : (breakdown?.discountAmount ?? '');
  const roundOffEnabled = Boolean(breakdown?.roundOffEnabled);

  const gstMinor = parseAmount(breakdown?.gstAmount);
  const discountAmountMinor = parseAmount(breakdown?.discountAmount);
  const finalMinor = parseAmount(breakdown?.finalPayable);
  const roundOffMinor = breakdown?.roundOffAmount !== undefined
    ? parseSignedMinorDecimal(breakdown.roundOffAmount)
    : (finalMinor !== null ? 0n : null);
  const lastMinor = breakdown?.lastAmount !== undefined
    ? parseAmount(breakdown.lastAmount)
    : finalMinor;
  const subtotalValue = breakdown?.preDiscountAmount ? parseAmount(breakdown.preDiscountAmount) : total;

  const renderGstValue = () => {
    if (gstMinor !== null) return money(gstMinor);
    if (total === null) return <span className="imm-fb__muted">Awaiting pricing</span>;
    if (gst?.loading) return <span className="imm-fb__muted">Loading…</span>;
    if (gst?.requiresConfirmation) return <span className="imm-fb__warn">Unconfirmed</span>;
    if (gst?.unavailable) return <span className="imm-fb__warn">Unavailable</span>;
    return <span className="imm-fb__muted">—</span>;
  };

  const renderCalculatedAmount = (minor) => {
    if (liveError) return <span className="imm-fb__warn">Invalid</span>;
    if (minor !== null) return money(minor);
    if (total === null) return <span className="imm-fb__muted">Awaiting pricing</span>;
    return <span className="imm-fb__muted">—</span>;
  };

  const renderRoundOffValue = () => {
    if (liveError) return <span className="imm-fb__warn">Invalid</span>;
    if (roundOffMinor !== null) return formatSignedMoney(roundOffMinor);
    if (total === null) return <span className="imm-fb__muted">—</span>;
    return <span className="imm-fb__muted">—</span>;
  };

  const footerMeta = isSaved && saved?.recordedAt ? `Saved ${shortRecordedDate(saved.recordedAt)}` : '';
  const showFooter = Boolean(footerMeta || gst?.canRetry || (value && onReset));
  const controlsDisabled = disabled || total === null;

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
            data-testid="row-imm-financial-discountInput"
          >
            <th scope="row">
              <label className="imm-fb__input-label" htmlFor="imm-fin-discountAmount">Discount</label>
            </th>
            <td>
              <div className="imm-fb__discount-control">
                <div className="imm-fb__mode" role="group" aria-label="Discount mode">
                  <button
                    type="button"
                    className={`imm-fb__mode-btn${discountType === 'flat' ? ' imm-fb__mode-btn--active' : ''}`}
                    aria-pressed={discountType === 'flat'}
                    aria-label="Flat discount in INR"
                    disabled={controlsDisabled}
                    data-testid="button-imm-discount-type-flat"
                    onClick={() => onDiscountTypeChange?.('flat')}
                  >
                    ₹
                  </button>
                  <button
                    type="button"
                    className={`imm-fb__mode-btn${discountType === 'percent' ? ' imm-fb__mode-btn--active' : ''}`}
                    aria-pressed={discountType === 'percent'}
                    aria-label="Percentage discount"
                    disabled={controlsDisabled}
                    data-testid="button-imm-discount-type-percent"
                    onClick={() => onDiscountTypeChange?.('percent')}
                  >
                    %
                  </button>
                </div>
                <div className="imm-fb__input-wrap">
                  {discountType === 'flat' && (
                    <span className="imm-fb__currency" aria-hidden="true">₹</span>
                  )}
                  <input
                    id="imm-fin-discountAmount"
                    className="imm-fb__input"
                    type="text"
                    inputMode="decimal"
                    maxLength={discountType === 'percent' ? 6 : 14}
                    placeholder="0.00"
                    value={discountValue}
                    disabled={controlsDisabled}
                    aria-describedby={activeError ? 'imm-financial-error' : undefined}
                    aria-invalid={Boolean(activeError)}
                    data-testid="input-imm-financial-discountAmount"
                    onChange={(event) => onDiscountChange(event.target.value)}
                  />
                  {discountType === 'percent' && (
                    <span className="imm-fb__currency" aria-hidden="true">%</span>
                  )}
                </div>
              </div>
            </td>
          </tr>
          <tr className="imm-fb__row" data-testid="row-imm-financial-discountAmount">
            <th scope="row">Discount amount</th>
            <td data-testid="text-imm-financial-discountAmount">{renderCalculatedAmount(discountAmountMinor)}</td>
          </tr>
          <tr className="imm-fb__row imm-fb__row--subtotal" data-testid="row-imm-financial-finalPayable">
            <th scope="row">Final payable</th>
            <td data-testid="text-imm-financial-finalPayable">{renderCalculatedAmount(finalMinor)}</td>
          </tr>
          <tr className="imm-fb__row imm-fb__row--roundoff" data-testid="row-imm-financial-roundOff">
            <th scope="row">
              <label className="imm-fb__check-label" htmlFor="imm-fin-roundOff">
                <input
                  id="imm-fin-roundOff"
                  className="imm-fb__checkbox"
                  type="checkbox"
                  checked={roundOffEnabled}
                  disabled={controlsDisabled}
                  data-testid="checkbox-imm-financial-roundOff"
                  onChange={(event) => onRoundOffChange?.(event.target.checked)}
                />
                <span>Round off</span>
              </label>
            </th>
            <td data-testid="text-imm-financial-roundOff">{renderRoundOffValue()}</td>
          </tr>
          <tr className="imm-fb__row imm-fb__row--payable" data-testid="row-imm-financial-lastAmount">
            <th scope="row">Last amount</th>
            <td data-testid="text-imm-financial-lastAmount">{renderCalculatedAmount(lastMinor)}</td>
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
                {saved ? 'Discard edits' : 'Reset pricing'}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
