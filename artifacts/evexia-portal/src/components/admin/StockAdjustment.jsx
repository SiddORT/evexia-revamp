import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { businessTextError } from '../../services/masterValidation.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import Dialog from './Dialog.jsx';
import SearchableSelect from './SearchableSelect.jsx';
import './stockAdjustment.css';
import {
  adjustmentChoices,
  forgetAdjustment,
  listStock,
  MAX_MILLI,
  milli,
  newKey,
  pendingAdjustment,
  previewAdjustment,
  previewAdjustmentEdit,
  reconcileAdjustment,
  rememberAdjustment,
  saveAdjustment,
  saveAdjustmentEdit,
  sumMilli,
} from '../../services/serverInventory.js';

export default function StockAdjustment({ row = null, editRecord = null, allowAllergenSelect = false, correctionOf = null, onClose, onCommitted }) {
  const isEdit = Boolean(editRecord?.id);
  const canSelectAllergen = allowAllergenSelect && !isEdit;
  const [selectedProductId, setSelectedProductId] = useState(() => editRecord?.productId || row?.productId || '');
  const [allergens, setAllergens] = useState(null);
  const [allergensError, setAllergensError] = useState('');
  const [allergensTick, setAllergensTick] = useState(0);

  const [choices, setChoices] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [pendingError, setPendingError] = useState('');
  const [tick, setTick] = useState(0);
  const [direction, setDirection] = useState(() => editRecord?.direction || 'add');
  const [quantity, setQuantity] = useState(() => (editRecord?.quantity != null ? String(editRecord.quantity) : ''));
  const [reason, setReason] = useState(() => editRecord?.reason || '');
  const [locationId, setLocationId] = useState(() => (editRecord?.direction === 'add' ? (editRecord.locationId || '') : ''));
  const [lotKey, setLotKey] = useState(() => (editRecord?.direction === 'reduce' && editRecord.lotId ? `${editRecord.lotId}|${editRecord.locationId || ''}` : ''));
  const [batchNo, setBatchNo] = useState(() => (editRecord?.direction === 'add' ? (editRecord.batchNo || '') : ''));
  const [expiryDate, setExpiryDate] = useState(() => (editRecord?.direction === 'add' ? (editRecord.expiryDate || '') : ''));
  const [errors, setErrors] = useState({});
  const [review, setReview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(null);
  const [pending, setPending] = useState(null);
  const busyRef = useRef(false);
  const keyRef = useRef(null);
  const frozenRef = useRef(null);

  const activeProductId = isEdit ? editRecord.productId : (canSelectAllergen ? selectedProductId : (row?.productId || ''));

  useEffect(() => {
    if (!canSelectAllergen) return undefined;
    const c = new AbortController();
    let live = true;
    setAllergensError('');
    listStock({ snapshot: true, offset: 0, limit: 25 }, c.signal)
      .then((data) => {
        if (!live) return;
        const rows = (data.snapshot || data.items || []).filter((r) => r.itemKind !== 'combo');
        setAllergens(rows);
      })
      .catch((e) => {
        if (live && !c.signal.aborted) {
          setAllergensError(e.message || 'Active allergens could not be loaded.');
        }
      });
    return () => { live = false; c.abort(); };
  }, [canSelectAllergen, allergensTick]);

  useEffect(() => {
    setPendingError('');
    try {
      const p = pendingAdjustment();
      setPending(p);
      keyRef.current = p?.key || null;
    } catch (e) {
      setPendingError(e.message);
    }
  }, [tick]);

  useEffect(() => {
    setChoices(null);
    setLoadError('');
    if (!activeProductId) return undefined;
    const c = new AbortController();
    let live = true;
    adjustmentChoices(activeProductId, c.signal)
      .then((d) => { if (live) setChoices(d); })
      .catch((e) => {
        if (live && !c.signal.aborted) {
          setLoadError(e.message || 'Adjustment choices could not be loaded.');
        }
      });
    return () => { live = false; c.abort(); };
  }, [activeProductId, tick]);

  const activeRow = useMemo(() => {
    if (isEdit) {
      return {
        productId: editRecord.productId,
        name: editRecord.productName || choices?.product?.name || '',
        concentration: editRecord.concentration ?? choices?.product?.concentration ?? '',
        unit: editRecord.unit || choices?.product?.unit || 'ml',
        itemKind: 'allergen',
      };
    }
    if (!canSelectAllergen) return row;
    if (!selectedProductId) return null;
    const picked = (allergens || []).find((item) => item.productId === selectedProductId);
    if (picked) return picked;
    if (choices?.product && choices.product.productId === selectedProductId) {
      return { ...choices.product, itemKind: choices.product.itemKind || 'allergen' };
    }
    if (row && row.productId === selectedProductId) return row;
    return { productId: selectedProductId, itemKind: 'allergen' };
  }, [isEdit, editRecord, canSelectAllergen, row, selectedProductId, allergens, choices]);

  const allergenOptions = useMemo(() => {
    if (!canSelectAllergen) return [];
    const list = (allergens || []).map((item) => {
      const conc = formatAllergenConcentration(item.concentration);
      const suffix = item.itemKind === 'in_house_reserve' ? ' · In-house reserve' : '';
      return {
        value: item.productId,
        label: `${item.name}${conc ? ` · ${conc}` : ''}${suffix}`,
        searchText: `${item.name} ${item.concentration || ''} ${conc} ${item.productId}`.toLocaleLowerCase(),
      };
    });
    if (selectedProductId && !list.some((o) => o.value === selectedProductId) && activeRow?.name) {
      const conc = formatAllergenConcentration(activeRow.concentration);
      list.unshift({
        value: selectedProductId,
        label: `${activeRow.name}${conc ? ` · ${conc}` : ''}`,
        searchText: `${activeRow.name} ${activeRow.concentration || ''} ${conc} ${selectedProductId}`.toLocaleLowerCase(),
      });
    }
    return list;
  }, [canSelectAllergen, allergens, selectedProductId, activeRow]);

  const searchAllergens = useCallback((query) => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return allergenOptions;
    return allergenOptions.filter((option) => option.searchText.includes(needle));
  }, [allergenOptions]);

  function handleAllergenChange(nextId) {
    if (busyRef.current || Boolean(pending) || Boolean(done)) return;
    if (nextId === selectedProductId) return;
    setSelectedProductId(nextId);
    setChoices(null);
    setLoadError('');
    setLocationId('');
    setLotKey('');
    setBatchNo('');
    setExpiryDate('');
    setErrors({});
    setReview(null);
    setError('');
    setMessage('');
  }

  const lots = useMemo(() => {
    if (direction !== 'reduce') return [];
    const base = (choices?.lots || []).map((l) => {
      if (
        isEdit
        && editRecord.direction === 'reduce'
        && l.lotId === editRecord.lotId
        && (l.locationId || null) === (editRecord.locationId || null)
      ) {
        return { ...l, available: sumMilli([l.available, editRecord.quantity]) };
      }
      return l;
    });
    if (
      isEdit
      && editRecord.direction === 'reduce'
      && editRecord.lotId
      && !base.some((l) => l.lotId === editRecord.lotId && (l.locationId || null) === (editRecord.locationId || null))
    ) {
      base.unshift({
        lotId: editRecord.lotId,
        locationId: editRecord.locationId || null,
        locationName: editRecord.locationName || 'Unallocated',
        available: String(editRecord.quantity),
        batchNo: editRecord.batchNo || null,
        source: 'saved lot',
      });
    }
    return base;
  }, [choices, direction, isEdit, editRecord]);
  const lot = lots.find((l) => `${l.lotId}|${l.locationId || ''}` === lotKey);
  function edit(setter) { return (e) => { setter(e.target.value); setReview(null); setError(''); }; }

  function validate() {
    const er = {};
    if (!activeProductId) er.allergen = 'Choose an individual allergen.';
    const q = milli(quantity);
    if (q === null || q <= 0n) er.quantity = 'Enter a positive quantity; up to six source decimals round half-up to two places, at least 0.01.';
    else if (q > MAX_MILLI) er.quantity = 'Quantity cannot exceed 1000000.';
    else if (direction === 'reduce' && lot && milli(lot.available) !== null && q > milli(lot.available)) er.quantity = `Quantity exceeds available ${lot.available}.`;
    if (!reason.trim()) er.reason = 'A reason is required.';
    else if (businessTextError(reason)) er.reason = businessTextError(reason);
    if (er.reason) document.getElementById('adjust-reason')?.focus();
    if (direction === 'add' && !locationId) er.location = 'Choose an active location.';
    if (direction === 'reduce' && !lot) er.lot = 'Choose the exact lot and location to reduce.';
    setErrors(er);
    return Object.keys(er).length === 0;
  }

  const body = () => {
    const base = direction === 'add'
      ? { productId: activeProductId, direction, quantity: quantity.trim(), reason: reason.trim(), locationId, lotId: null, batchNo: batchNo.trim() || null, expiryDate: expiryDate || null, correctionOf: (isEdit ? editRecord.correctionOf : correctionOf?.trim()) || null }
      : { productId: activeProductId, direction, quantity: quantity.trim(), reason: reason.trim(), locationId: lot.locationId || null, lotId: lot.lotId, batchNo: null, expiryDate: null, correctionOf: (isEdit ? editRecord.correctionOf : correctionOf?.trim()) || null };
    return isEdit ? { ...base, expectedVersion: editRecord.version || 1 } : base;
  };

  async function doPreview() {
    if (busyRef.current || !validate()) return;
    busyRef.current = true;
    setBusy(true); setError('');
    try {
      const res = isEdit
        ? await previewAdjustmentEdit(editRecord.id, body())
        : await previewAdjustment(body());
      setReview(res);
    } catch (e) { setError(e.message || 'Preview failed.'); }
    busyRef.current = false; setBusy(false);
  }

  async function commit() {
    if (!review || busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setMessage('');
    try {
      const key = keyRef.current || newKey();
      const frozen = frozenRef.current || { ...body(), reviewToken: review.reviewToken };
      await rememberAdjustment(key); keyRef.current = key; frozenRef.current = frozen; setPending({ key });
      const res = isEdit
        ? await saveAdjustmentEdit(editRecord.id, { ...frozen, idempotencyKey: key })
        : await saveAdjustment({ ...frozen, idempotencyKey: key });
      await forgetAdjustment(key); keyRef.current = null; setPending(null); frozenRef.current = null;
      setDone(res); onCommitted?.(res);
    } catch (e) {
      setError(e.ambiguous ? `${e.message} Do not start another adjustment. Use Check outcome or Retry the same reviewed adjustment.` : (e.message || 'Save failed.'));
      // Even a rejected retry cannot prove that a delayed earlier request did
      // not commit. Only serialized reconciliation may close a sent identity.
    }
    busyRef.current = false; setBusy(false);
  }

  async function check() {
    const key = keyRef.current; if (!key) return;
    busyRef.current = true; setBusy(true); setError('');
    try {
      const r = await reconcileAdjustment(key);
      if (r.state === 'committed') {
        await forgetAdjustment(key); keyRef.current = null; setPending(null); frozenRef.current = null;
        setDone(r.adjustment); onCommitted?.(r.adjustment);
      } else if (r.state === 'not_committed') {
        await forgetAdjustment(key); keyRef.current = null; setPending(null); frozenRef.current = null;
        setReview(null);
        setMessage('The earlier save was not committed and its identity is cancelled. Review the adjustment again before saving.');
      } else {
        setError('The outcome could not be determined. Try again.');
      }
    } catch (e) { setError(e.message || 'Outcome check failed.'); }
    busyRef.current = false; setBusy(false);
  }

  const close = () => { if (!busyRef.current) onClose(); };
  const a = done;
  const formLocked = busy || Boolean(pending);
  const quantityUnit = activeRow?.itemKind === 'combo' ? (choices?.product?.unit || activeRow?.unit || 'unit') : 'ml';

  const description = isEdit
    ? (
      <>
        <span className="sa-product">{activeRow?.name} {formatAllergenConcentration(activeRow?.concentration)}</span>
        <span className="sa-note">Edits create an append-only audited revision that reverses the prior stock posting and posts the updated adjustment.</span>
      </>
    )
    : canSelectAllergen
      ? (
        <span className="sa-note">
          Choose an individual allergen to adjust. Adjustments are append-only and take effect when committed.{correctionOf ? ' This compensates an earlier adjustment.' : ''}
        </span>
      )
      : (
        <>
          <span className="sa-product">{activeRow?.name} {formatAllergenConcentration(activeRow?.concentration)}</span>
          <span className="sa-note">Adjustments are append-only and take effect when committed.{correctionOf ? ' This compensates an earlier adjustment.' : ''}</span>
        </>
      );

  return (
    <Dialog
      className="stock-adjust"
      eyebrow={isEdit ? 'Inventory / Manual adjustment' : 'Super Admin only'}
      title={isEdit ? 'Edit manual adjustment' : 'Manual adjustment'}
      onClose={close}
      dismissDisabled={busy}
      description={description}
      footer={done ? (
        <button type="button" className="admin-button" onClick={onClose} data-testid="button-adjust-done">Close</button>
      ) : (
        <>
          <button type="button" className="admin-button admin-button--secondary" onClick={close} disabled={busy} data-testid="button-adjust-cancel">Cancel</button>
          {pending && <button type="button" className="admin-button admin-button--secondary" onClick={check} disabled={busy} data-testid="button-adjust-check">Check outcome</button>}
          {pending && review ? (
            <button type="button" className="admin-button" onClick={commit} disabled={busy} data-testid="button-adjust-retry">{isEdit ? 'Retry same edit' : 'Retry same adjustment'}</button>
          ) : review ? (
            <button type="button" className="admin-button" onClick={commit} disabled={busy || Boolean(pending)} data-testid="button-adjust-commit">{isEdit ? 'Commit edit' : 'Commit adjustment'}</button>
          ) : (
            <button type="button" className="admin-button" onClick={doPreview} disabled={busy || !activeProductId || !choices || Boolean(pending) || Boolean(pendingError)} data-testid="button-adjust-preview">{isEdit ? 'Review edit' : 'Review adjustment'}</button>
          )}
        </>
      )}
    >
      <div className="sa-body" role="region" aria-label="Adjustment content" tabIndex={0}>
        {canSelectAllergen && !done && (
          <div className="sa-allergen-section">
            <label className="sa-label" htmlFor="adjust-allergen">
              Allergen <em>(required)</em>
            </label>
            {allergensError ? (
              <div className="admin-feedback admin-feedback--error inv-banner" role="alert" data-testid="status-adjust-allergens-error">
                <p>{allergensError}</p>
                <button
                  type="button"
                  className="admin-button admin-button--secondary"
                  onClick={() => setAllergensTick((t) => t + 1)}
                  data-testid="button-adjust-allergens-retry"
                >
                  Retry
                </button>
              </div>
            ) : (
              <SearchableSelect
                id="adjust-allergen"
                label="Allergen"
                value={selectedProductId}
                options={allergenOptions}
                searchOptions={searchAllergens}
                onChange={handleAllergenChange}
                placeholder={allergens === null ? 'Loading active allergens…' : 'Search by allergen name or concentration'}
                emptyMessage={allergens === null ? 'Loading active allergens…' : 'No matching allergens found'}
                loading={allergens === null}
                disabled={formLocked || allergens === null}
                invalid={Boolean(errors.allergen)}
                describedBy={errors.allergen ? 'adjust-allergen-error' : undefined}
                viewportMenu
              />
            )}
            {errors.allergen && <small id="adjust-allergen-error" className="adjust-error" role="alert">{errors.allergen}</small>}
          </div>
        )}

        {pendingError && (
          <div className="admin-feedback admin-feedback--error inv-banner" role="alert">
            <p>{pendingError}</p>
            <button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((t) => t + 1)}>Retry</button>
          </div>
        )}
        {loadError && (
          <div className="admin-feedback admin-feedback--error inv-banner" role="alert">
            <p>{loadError}</p>
            <button type="button" className="admin-button admin-button--secondary" onClick={() => setTick((t) => t + 1)} data-testid="button-adjust-load-retry">Retry</button>
          </div>
        )}
        {message && <div className="admin-feedback" role="status" data-testid="status-adjust-message">{message}</div>}
        {error && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-adjust-error">{error}</div>}
        {pending && !done && !review && (
          <div className="admin-feedback" role="alert" data-testid="status-adjust-pending">
            <p>A previous adjustment save has an unconfirmed outcome. Check it before making another.</p>
          </div>
        )}

        {done ? (
          <div className="admin-feedback" role="status" data-testid="status-adjust-done">
            {isEdit ? 'Adjustment edit recorded.' : 'Adjustment recorded.'} {a?.direction === 'add' ? 'Added' : 'Reduced'} {a?.quantity} {a?.unit || activeRow?.unit || 'ml'}. Affected lot/location balance now {a?.after}.
          </div>
        ) : canSelectAllergen && !activeProductId ? (
          !allergensError && (
            <div className="admin-empty sa-state" role="status" data-testid="status-adjust-select-prompt">
              <strong>{allergens === null ? 'Loading active allergens…' : 'Select an allergen to continue'}</strong>
              <p>
                {allergens === null
                  ? 'Fetching individual allergens available for manual adjustment.'
                  : 'Choose an individual allergen above to load its available lots and storage locations.'}
              </p>
            </div>
          )
        ) : !choices && !loadError && !pendingError ? (
          <div className="admin-empty sa-state" role="status">
            <strong>Loading adjustment choices…</strong>
            <p>Loading available lots and active storage locations.</p>
          </div>
        ) : choices && (
          <div className="adjust-form">
            <fieldset className="adjust-field sa-direction" disabled={formLocked}>
              <legend>Direction <em>(required)</em></legend>
              <label className="sa-radio">
                <input type="radio" name="adj-dir" checked={direction === 'add'} onChange={() => { setDirection('add'); setReview(null); }} data-testid="radio-adjust-add" />
                <span>Add</span>
              </label>
              <label className="sa-radio">
                <input type="radio" name="adj-dir" checked={direction === 'reduce'} onChange={() => { setDirection('reduce'); setReview(null); }} data-testid="radio-adjust-reduce" />
                <span>Reduce</span>
              </label>
            </fieldset>

            {direction === 'reduce' ? (
              <label className="adjust-field">
                <span className="sa-label">Lot and location <em>(required)</em></span>
                <select className="admin-select" value={lotKey} onChange={edit(setLotKey)} disabled={formLocked} data-testid="select-adjust-lot">
                  <option value="">Choose lot</option>
                  {lots.map((l) => (
                    <option key={`${l.lotId}|${l.locationId || ''}`} value={`${l.lotId}|${l.locationId || ''}`}>
                      {l.batchNo || 'No batch'} · {l.source} · {l.locationId ? l.locationName : 'Unallocated'} · available {l.available}
                    </option>
                  ))}
                </select>
                {errors.lot && <small className="adjust-error" role="alert">{errors.lot}</small>}
              </label>
            ) : (
              <>
                <label className="adjust-field">
                  <span className="sa-label">Location <em>(required)</em></span>
                  <select className="admin-select" value={locationId} onChange={edit(setLocationId)} disabled={formLocked} data-testid="select-adjust-location">
                    <option value="">Choose location</option>
                    {choices.locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                  {errors.location && <small className="adjust-error" role="alert">{errors.location}</small>}
                </label>
                <div className="sa-row">
                  <label className="adjust-field">
                    <span className="sa-label">Batch number <em>(optional, new lot only)</em></span>
                    <input className="admin-input" maxLength={120} value={batchNo} onChange={edit(setBatchNo)} disabled={formLocked} data-testid="input-adjust-batch" />
                  </label>
                  <label className="adjust-field">
                    <span className="sa-label">Expiry date <em>(optional, new lot only)</em></span>
                    <input type="date" className="admin-input" value={expiryDate} onChange={edit(setExpiryDate)} disabled={formLocked} data-testid="input-adjust-expiry" />
                  </label>
                </div>
              </>
            )}

            <label className="adjust-field">
              <span className="sa-label">Quantity ({quantityUnit}) <em>(required)</em></span>
              <input className="admin-input" inputMode="decimal" value={quantity} onChange={edit(setQuantity)} disabled={formLocked} data-testid="input-adjust-quantity" />
              {errors.quantity && <small className="adjust-error" role="alert">{errors.quantity}</small>}
            </label>

            <label className="adjust-field">
              <span className="sa-label">Reason <em>(required)</em></span>
              <textarea
                id="adjust-reason"
                aria-invalid={Boolean(errors.reason)}
                aria-describedby={errors.reason ? 'adjust-reason-error' : undefined}
                className="admin-input"
                rows={3}
                maxLength={2000}
                value={reason}
                onChange={edit(setReason)}
                disabled={formLocked}
                data-testid="input-adjust-reason"
              />
              {errors.reason && <small id="adjust-reason-error" className="adjust-error" role="alert">{errors.reason}</small>}
            </label>

            {review && (
              <div className="adjust-review" data-testid="section-adjust-review">
                <div><span>Before</span><strong className="inv-mono">{review.adjustment.before}</strong></div>
                <div><span>Change</span><strong className="inv-mono">{review.adjustment.delta}</strong></div>
                <div><span>After</span><strong className="inv-mono">{review.adjustment.after}</strong></div>
                <p className="mr-form__hint">
                  {review.adjustment.scope} at {review.adjustment.locationName || 'Unallocated'}. This is the affected lot/location balance, not total allergen stock. Review, then commit explicitly.
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </Dialog>
  );
}
