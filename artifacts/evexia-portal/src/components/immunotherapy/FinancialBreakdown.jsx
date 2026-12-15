import { money, parseAmount } from '../../services/serverImmunotherapy.js';
import { FINANCIAL_FIELDS } from '../../services/immunotherapyFinancials.js';

export function SavedFinancialBreakdown({ evidence }) {
  return <section aria-label="Saved financial breakdown">
    <h3>Saved financial breakdown</h3>
    {!evidence ? <p className="imm-hint">Not recorded. IT Total Sales, Gross Sales and achievement remain unavailable for this order; missing values are not zero.</p>
      : <><dl className="imm-facts">{FINANCIAL_FIELDS.map(([key, label]) =>
        <div key={key}><dt>{label}</dt><dd>{money(parseAmount(evidence[key]))}</dd></div>)}</dl>
        <p className="imm-hint">Manually confirmed and saved on {evidence.recordedAt}. This is separate from current-policy estimates.</p></>}
  </section>;
}

export default function FinancialBreakdown({ value, saved, total, disabled, onChange, error, compact = false }) {
  const displayed = value || saved || {};
  if (compact) {
    return <details className="imm-financial-disclosure" open={Boolean(value || error)}>
      <summary id="imm-financialBreakdown" tabIndex={-1}>Financial breakdown (optional)</summary>
      <div className="imm-financial-disclosure__body">
        {FINANCIAL_FIELDS.map(([key, label]) => <label key={key} className="imm-field">
          {label}
          <input type="text" inputMode="decimal" maxLength={14} value={displayed[key] ?? ''} disabled={disabled}
            aria-describedby={error ? 'imm-financial-error' : undefined}
            aria-invalid={Boolean(error)} data-testid={`input-imm-financial-${key}`}
            onChange={(event) => onChange({ version: 1, ...Object.fromEntries(FINANCIAL_FIELDS.map(([field]) =>
              [field, displayed[field] ?? ''])), [key]: event.target.value })} />
        </label>)}
        {value && <button type="button" className="imm-link-btn" disabled={disabled} onClick={() => onChange(undefined)}>Clear breakdown</button>}
        {error && <p className="imm-error" role="alert" id="imm-financial-error">{error}</p>}
      </div>
    </details>;
  }
  return <section aria-labelledby="imm-financialBreakdown" className="imm-section">
    <h3 id="imm-financialBreakdown" tabIndex={-1}>Manual financial breakdown (INR)</h3>
    <p className="imm-hint">Optional until confirmed. Leave unknown history unrecorded. To save evidence, explicitly complete every amount, including zero GST or discount. Pre-discount amount + GST − discount must equal the existing payable of {money(total)}. SUB MRPs, receipts, credits and documents are not changed by these fields.</p>
    {FINANCIAL_FIELDS.map(([key, label, help]) => <label key={key} className="imm-field">
      {label}
      <input type="text" inputMode="decimal" maxLength={14} value={displayed[key] ?? ''} disabled={disabled}
        aria-describedby={`imm-financial-${key}-help${error ? ' imm-financial-error' : ''}`}
        aria-invalid={Boolean(error)} data-testid={`input-imm-financial-${key}`}
        onChange={(event) => onChange({ version: 1, ...Object.fromEntries(FINANCIAL_FIELDS.map(([field]) =>
          [field, displayed[field] ?? ''])), [key]: event.target.value })} />
      <span className="imm-hint" id={`imm-financial-${key}-help`}>{help}</span>
    </label>)}
    {value && <button type="button" className="imm-link-btn" disabled={disabled} onClick={() => onChange(undefined)}>Discard breakdown edits; retain saved evidence</button>}
    {error && <p className="imm-error" role="alert" id="imm-financial-error">{error}</p>}
    <SavedFinancialBreakdown evidence={saved} />
  </section>;
}
