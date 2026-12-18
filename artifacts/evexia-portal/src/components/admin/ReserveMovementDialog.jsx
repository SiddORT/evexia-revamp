import { useState } from 'react';
import Dialog from './Dialog.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { defaultDilutionExpiryDate, reserveConfiguration } from '../../services/reserveDilution.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';

export default function ReserveMovementDialog({ lot, sourceName, movementDate, applied, onApply, onClose, returnFocusRef, displayDate }) {
  const can = useResourceActions('in_house_stock');
  const defaultExpiry = defaultDilutionExpiryDate(movementDate);
  const [draft, setDraft] = useState({
    quantity: applied.quantity,
    dilute: applied.dilute,
    factor: applied.factor,
    resultingExpiryDate: applied.dilute === true ? (applied.resultingExpiryDate || defaultExpiry) : '',
  });
  const [errors, setErrors] = useState({});
  const change = (patch) => { setDraft((d) => ({ ...d, ...patch })); setErrors({}); };
  const calculated = reserveConfiguration(lot, { ...draft, movementDate });
  const permitted = draft.dilute === true ? can.convert : draft.dilute === false && can.transfer;
  const apply = () => {
    setErrors(calculated.errors);
    if (permitted && !Object.keys(calculated.errors).length) {
      onApply({
        quantity: draft.quantity,
        dilute: draft.dilute,
        factor: draft.factor,
        resultingExpiryDate: draft.dilute && draft.resultingExpiryDate !== defaultExpiry ? draft.resultingExpiryDate : null,
      });
    }
  };
  const expiryCustomized = Boolean(draft.dilute === true && defaultExpiry && draft.resultingExpiryDate && draft.resultingExpiryDate !== defaultExpiry);
  return <Dialog title="Configure in-house reserve" eyebrow="Move stock / Draft only" className="ms-config-dialog"
    description="Apply changes to this draft only. Stock changes only after server review and final confirmation."
    onClose={onClose} returnFocusRef={returnFocusRef}
    footer={<><button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Cancel configuration</button>
      <button type="button" className="admin-button" disabled={!permitted} onClick={apply}>Apply configuration</button></>}>
    <div className="ms-config-content">
      <section className="ms-config-source" aria-labelledby="reserve-product-name">
        <div className="ms-config-source__head">
          <p className="ms-config-caption">Source reserve</p>
          <h3 id="reserve-product-name" data-testid="text-reserve-product">{lot.productName}</h3>
        </div>
        <dl className="ms-config-meta">
          <div><dt>Source</dt><dd>{sourceName}</dd></div>
          <div><dt>Batch</dt><dd>{lot.batchNo || 'unavailable'}</dd></div>
          <div className="ms-config-meta__identifier"><dt>Reserve identifier</dt><dd>{lot.reserveId || lot.id}</dd></div>
          <div><dt>Concentration</dt><dd>{formatAllergenConcentration(lot.concentration) || 'unavailable'}</dd></div>
          <div><dt>Available quantity</dt><dd>{lot.available} {lot.unit || 'ml'}</dd></div>
          <div><dt>Expiry</dt><dd>{lot.expiryDate ? displayDate(lot.expiryDate) : 'unavailable'}</dd></div>
        </dl>
      </section>
      <div className="ms-config-body">
        <section className="ms-config-fields" aria-labelledby="reserve-configuration-heading">
          <h3 id="reserve-configuration-heading" className="ms-config-heading">Configure transfer</h3>
          <div className="ms-config-controls">
            <div className="ms-config-field">
              <label htmlFor="reserve-source-quantity">Source input quantity ({lot.unit || 'ml'})</label>
              <input id="reserve-source-quantity" className="mr-form__control" inputMode="decimal" autoComplete="off" value={draft.quantity}
                onChange={(e) => change({ quantity: e.target.value })} aria-invalid={Boolean(errors.quantity)} aria-describedby={errors.quantity ? 'reserve-quantity-error' : undefined} data-testid="input-reserve-quantity" />
              {errors.quantity && <p id="reserve-quantity-error" className="mr-form__error" role="alert">{errors.quantity}</p>}
            </div>
            <fieldset className="ms-dilute" aria-invalid={Boolean(errors.dilute)} aria-describedby={errors.dilute ? 'reserve-dilute-error' : undefined}>
              <legend>Dilute this in-house reserve?</legend>
              <div className="ms-dilute__choices">{[[true, 'Yes'], [false, 'No']].map(([value, text]) => <label key={text} className={draft.dilute === value ? 'ms-dilute__choice--selected' : undefined}>
                <input type="radio" name="reserve-dilution" disabled={value ? !can.convert : !can.transfer} checked={draft.dilute === value}
                  onChange={() => change({
                    dilute: value,
                    factor: value ? draft.factor : '',
                    resultingExpiryDate: value ? (draft.resultingExpiryDate || defaultExpiry) : '',
                  })}
                  aria-invalid={Boolean(errors.dilute)} aria-describedby={errors.dilute ? 'reserve-dilute-error' : undefined} data-testid={`radio-reserve-dilution-${text.toLowerCase()}`} />{text}</label>)}</div>
              {errors.dilute && <p id="reserve-dilute-error" className="mr-form__error" role="alert">{errors.dilute}</p>}
            </fieldset>
            {draft.dilute === true && <div className="ms-config-dilution-row">
              <div className="ms-config-field">
                <label htmlFor="reserve-factor">Dilution factor</label>
                <select id="reserve-factor" className="mr-form__control" value={draft.factor}
                  onChange={(e) => change({ factor: e.target.value })} aria-invalid={Boolean(errors.dilute)} aria-describedby={errors.dilute ? 'reserve-dilute-error' : undefined} data-testid="select-reserve-factor">
                  <option value="">Select factor</option>{[2, 5, 10].map((f) => <option key={f} value={f}>{f}-fold</option>)}
                </select>
              </div>
              <div className="ms-config-field">
                <label htmlFor="reserve-resulting-expiry">Expiry after dilution</label>
                <input id="reserve-resulting-expiry" type="date" className="mr-form__control" value={draft.resultingExpiryDate}
                  onChange={(e) => change({ resultingExpiryDate: e.target.value })} aria-invalid={Boolean(errors.resultingExpiryDate)}
                  aria-describedby={errors.resultingExpiryDate ? 'reserve-expiry-error' : 'reserve-expiry-hint'} data-testid="input-reserve-expiry" />
                {errors.resultingExpiryDate
                  ? <p id="reserve-expiry-error" className="mr-form__error" role="alert">{errors.resultingExpiryDate}</p>
                  : <p id="reserve-expiry-hint" className="ms-config-hint">
                      Default: {defaultExpiry ? displayDate(defaultExpiry) : 'movement date + 2 years'}
                      {expiryCustomized && <> · <button type="button" className="ms-link" onClick={() => change({ resultingExpiryDate: defaultExpiry })}>Reset</button></>}
                    </p>}
              </div>
            </div>}
          </div>
        </section>
        <div className="ms-config-summary" role="status" aria-atomic="true" data-testid="status-reserve-output">
          <h3 className="ms-config-heading">Output preview</h3>
          {calculated.output
            ? <><dl className="ms-config-output">
                <div><dt>Output quantity</dt><dd>{calculated.output.quantity} <span>{lot.unit || 'ml'}</span></dd></div>
                <div><dt>Output concentration</dt><dd>{formatAllergenConcentration(calculated.output.concentration) || 'unavailable'}</dd></div>
                <div className="ms-config-output__expiry">
                  <dt>{draft.dilute ? 'Expiry after dilution' : 'Expiry (unchanged)'}</dt>
                  <dd data-testid="text-reserve-output-expiry">{calculated.output.expiryDate ? displayDate(calculated.output.expiryDate) : 'unavailable'}</dd>
                </div>
              </dl>
              <div className="ms-config-policy">
                {draft.dilute
                  ? <p>Quantity × fold · concentration ÷ fold.{expiryCustomized ? ' Custom post-dilution expiry.' : ' Default expiry: movement date + 2 years.'}</p>
                  : <p><strong>Not diluted · remains reserve-only.</strong> Concentration and expiry unchanged.</p>}
                <p><strong>Source deducted:</strong> {String(draft.quantity).trim()} {lot.unit || 'ml'} only.</p>
              </div></>
            : <p className="ms-config-policy">{Object.values(calculated.errors)[0] || 'Enter quantity and choose Yes or No to calculate output.'}</p>}
        </div>
      </div>
    </div>
  </Dialog>;
}
