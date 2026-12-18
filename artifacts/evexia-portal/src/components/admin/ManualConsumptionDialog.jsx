import { useEffect, useMemo, useRef, useState } from 'react';
import Dialog from './Dialog.jsx';
import { businessTextError } from '../../services/masterValidation.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import {
  createManualConsumption,
  editManualConsumption,
  manualConsumptionChoices,
  MAX_MILLI,
  milli,
  sumMilli,
} from '../../services/serverInventory.js';

export default function ManualConsumptionDialog({ editRecord = null, onClose, onCreated }) {
  const isEdit = Boolean(editRecord?.id);
  const [allergens, setAllergens] = useState(null);
  const [orders, setOrders] = useState([]);
  const [lots, setLots] = useState([]);
  const [lotsLoading, setLotsLoading] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [lotsError, setLotsError] = useState('');
  const [tick, setTick] = useState(0);

  const [allergenId, setAllergenId] = useState(() => editRecord?.allergenId || '');
  const [lotKey, setLotKey] = useState(() => (editRecord?.lotId ? `${editRecord.lotId}|${editRecord.locationId || ''}` : ''));
  const [quantity, setQuantity] = useState(() => (editRecord?.quantity != null ? String(editRecord.quantity) : ''));
  const [orderId, setOrderId] = useState(() => editRecord?.orderId || '');
  const [suborder, setSuborder] = useState(() => editRecord?.suborder || '');
  const [reason, setReason] = useState(() => editRecord?.reason || '');
  const initialAllergenRef = useRef(editRecord?.allergenId || '');

  const [errors, setErrors] = useState({});
  const [submitError, setSubmitError] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let live = true;
    setLoadError('');
    manualConsumptionChoices(null, controller.signal)
      .then((data) => {
        if (!live) return;
        const list = [...(data.allergens || [])];
        if (isEdit && editRecord.allergenId && !list.some((a) => a.productId === editRecord.allergenId)) {
          list.unshift({
            productId: editRecord.allergenId,
            allergenCode: editRecord.allergenCode || null,
            name: editRecord.allergenName,
            concentration: '',
            unit: 'ml',
            available: String(editRecord.quantity),
          });
        }
        setAllergens(list);
        const orderList = [...(data.orders || [])];
        if (isEdit && editRecord.orderId && !orderList.some((o) => o.id === editRecord.orderId)) {
          orderList.unshift({
            id: editRecord.orderId,
            number: editRecord.orderNumber || editRecord.orderId,
            status: '',
            suborders: editRecord.suborder ? [editRecord.suborder] : [],
          });
        }
        setOrders(orderList);
      })
      .catch((e) => {
        if (live && !controller.signal.aborted) {
          setLoadError(e.message || 'Manual consumption options could not be loaded.');
        }
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [tick, isEdit, editRecord]);

  useEffect(() => {
    if (allergenId !== initialAllergenRef.current) {
      setLotKey('');
      initialAllergenRef.current = '';
    }
    setLots([]);
    setLotsError('');
    if (!allergenId) return undefined;
    const controller = new AbortController();
    let live = true;
    setLotsLoading(true);
    manualConsumptionChoices(allergenId, controller.signal)
      .then((data) => {
        if (!live) return;
        const rawLots = (data.lots || []).map((l) => {
          if (
            isEdit
            && allergenId === editRecord.allergenId
            && l.lotId === editRecord.lotId
            && (l.locationId || null) === (editRecord.locationId || null)
          ) {
            return { ...l, available: sumMilli([l.available, editRecord.quantity]) };
          }
          return l;
        });
        if (
          isEdit
          && allergenId === editRecord.allergenId
          && editRecord.lotId
          && !rawLots.some((l) => l.lotId === editRecord.lotId && (l.locationId || null) === (editRecord.locationId || null))
        ) {
          rawLots.unshift({
            lotId: editRecord.lotId,
            locationId: editRecord.locationId || null,
            locationName: editRecord.locationName || 'Unallocated',
            available: String(editRecord.quantity),
            batchNo: editRecord.batchNo || null,
            expiryDate: null,
            source: 'saved lot',
          });
        }
        setLots(rawLots);
      })
      .catch((e) => {
        if (live && !controller.signal.aborted) {
          setLotsError(e.message || 'Usable lots could not be loaded for this allergen.');
        }
      })
      .finally(() => {
        if (live) setLotsLoading(false);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [allergenId, isEdit, editRecord]);

  const selectedLot = useMemo(
    () => lots.find((l) => `${l.lotId}|${l.locationId || ''}` === lotKey) || null,
    [lots, lotKey],
  );

  const selectedOrder = useMemo(
    () => orders.find((o) => o.id === orderId) || null,
    [orders, orderId],
  );

  function validate() {
    const next = {};
    if (!allergenId) next.allergen = 'Choose an allergen with usable stock.';
    if (!selectedLot) next.lot = 'Choose a usable lot and storage location.';
    const q = milli(quantity);
    if (q === null || q <= 0n) {
      next.quantity = 'Enter a positive quantity in ml (at least 0.01).';
    } else if (q > MAX_MILLI) {
      next.quantity = 'Quantity cannot exceed 1000000 ml.';
    } else if (selectedLot && milli(selectedLot.available) !== null && q > milli(selectedLot.available)) {
      next.quantity = `Quantity exceeds available usable stock (${selectedLot.available} ml).`;
    }
    if (!reason.trim()) {
      next.reason = 'Enter a reason or notes for this consumption.';
    } else if (businessTextError(reason)) {
      next.reason = businessTextError(reason);
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (busyRef.current || !validate()) return;
    busyRef.current = true;
    setBusy(true);
    setSubmitError('');
    try {
      const payload = {
        allergenId,
        lotId: selectedLot.lotId,
        locationId: selectedLot.locationId || null,
        quantity: quantity.trim(),
        orderId: orderId || null,
        suborder: orderId && suborder ? suborder : null,
        reason: reason.trim(),
      };
      const saved = isEdit
        ? await editManualConsumption(
          String(editRecord.id).replace(/^manual:/, ''),
          { ...payload, expectedVersion: editRecord.version || 1 },
        )
        : await createManualConsumption(payload);
      onCreated?.(saved);
    } catch (e) {
      setSubmitError(e.message || (isEdit ? 'Manual consumption could not be updated.' : 'Manual consumption could not be recorded.'));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const close = () => {
    if (!busyRef.current) onClose();
  };

  return (
    <Dialog
      className="admin-dialog--wide admin-dialog--scroll"
      eyebrow="Inventory / Consumption"
      title={isEdit ? 'Edit manual consumption' : 'Add manual consumption'}
      onClose={close}
      dismissDisabled={busy}
      description={
        isEdit
          ? 'Saves an append-only audited revision that reverses the prior deduction and posts the updated consumption.'
          : 'Deducts usable allergen stock from the selected lot and storage location. Saved consumption entries are append-only.'
      }
      footer={
        <>
          <button
            type="button"
            className="admin-button admin-button--secondary"
            onClick={close}
            disabled={busy}
            data-testid="button-manual-consumption-cancel"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="manual-consumption-form"
            className="admin-button"
            disabled={busy || !allergens || Boolean(loadError) || lotsLoading}
            data-testid="button-manual-consumption-submit"
          >
            {busy ? (isEdit ? 'Saving…' : 'Recording…') : (isEdit ? 'Save changes' : 'Record consumption')}
          </button>
        </>
      }
    >
      <div className="admin-dialog__body" role="region" aria-label="Manual consumption form" tabIndex={0}>
        {loadError && (
          <div className="admin-feedback admin-feedback--error inv-banner" role="alert" data-testid="status-manual-consumption-load-error">
            <p>{loadError}</p>
            <button
              type="button"
              className="admin-button admin-button--secondary"
              onClick={() => setTick((t) => t + 1)}
            >
              Retry
            </button>
          </div>
        )}
        {submitError && (
          <div className="admin-feedback admin-feedback--error" role="alert" data-testid="status-manual-consumption-error">
            {submitError}
          </div>
        )}
        {!allergens && !loadError ? (
          <div className="admin-empty" role="status">
            <strong>Loading available allergens…</strong>
          </div>
        ) : allergens && allergens.length === 0 ? (
          <div className="admin-empty" role="status" data-testid="status-manual-consumption-no-stock">
            <strong>No usable allergen stock available</strong>
            <p>There are currently no allergens with usable stock available to consume.</p>
          </div>
        ) : (
          allergens && (
            <form id="manual-consumption-form" className="admin-dialog__grid" onSubmit={handleSubmit} noValidate>
              <label className="admin-dialog__field">
                <span className="admin-dialog__label">
                  Allergen <em>(required)</em>
                </span>
                <select
                  className="admin-select"
                  value={allergenId}
                  onChange={(e) => {
                    setAllergenId(e.target.value);
                    setSubmitError('');
                    setErrors((prev) => ({ ...prev, allergen: undefined, lot: undefined }));
                  }}
                  disabled={busy}
                  data-testid="select-manual-consumption-allergen"
                >
                  <option value="">Choose allergen</option>
                  {allergens.map((a) => (
                    <option key={a.productId} value={a.productId}>
                      {a.name} ({formatAllergenConcentration(a.concentration)}) · available {a.available} {a.unit}
                    </option>
                  ))}
                </select>
                {errors.allergen && <small className="admin-dialog__error" role="alert">{errors.allergen}</small>}
              </label>

              <label className="admin-dialog__field">
                <span className="admin-dialog__label">
                  Lot and storage location <em>(required)</em>
                </span>
                <select
                  className="admin-select"
                  value={lotKey}
                  onChange={(e) => {
                    setLotKey(e.target.value);
                    setSubmitError('');
                    setErrors((prev) => ({ ...prev, lot: undefined, quantity: undefined }));
                  }}
                  disabled={busy || !allergenId || lotsLoading}
                  data-testid="select-manual-consumption-lot"
                >
                  <option value="">
                    {!allergenId
                      ? 'Choose an allergen first'
                      : lotsLoading
                        ? 'Loading usable lots…'
                        : lots.length
                          ? 'Choose lot and storage location'
                          : 'No usable lots available'}
                  </option>
                  {lots.map((l) => {
                    const key = `${l.lotId}|${l.locationId || ''}`;
                    return (
                      <option key={key} value={key}>
                        {l.batchNo || 'No batch'} · {l.locationName}
                        {l.expiryDate ? ` · exp ${l.expiryDate}` : ''} · available {l.available} ml
                      </option>
                    );
                  })}
                </select>
                {lotsError && <small className="admin-dialog__error" role="alert">{lotsError}</small>}
                {errors.lot && <small className="admin-dialog__error" role="alert">{errors.lot}</small>}
              </label>

              <label className="admin-dialog__field">
                <span className="admin-dialog__label">
                  Quantity (ml) <em>(required)</em>
                </span>
                <input
                  className="admin-input"
                  inputMode="decimal"
                  placeholder={selectedLot ? `Up to ${selectedLot.available}` : 'e.g. 2.50'}
                  value={quantity}
                  onChange={(e) => {
                    setQuantity(e.target.value);
                    setSubmitError('');
                    setErrors((prev) => ({ ...prev, quantity: undefined }));
                  }}
                  disabled={busy}
                  data-testid="input-manual-consumption-quantity"
                />
                {errors.quantity && <small className="admin-dialog__error" role="alert">{errors.quantity}</small>}
              </label>

              <label className="admin-dialog__field">
                <span className="admin-dialog__label">
                  Immunotherapy order <em>(optional)</em>
                </span>
                <select
                  className="admin-select"
                  value={orderId}
                  onChange={(e) => {
                    setOrderId(e.target.value);
                    setSuborder('');
                    setSubmitError('');
                  }}
                  disabled={busy}
                  data-testid="select-manual-consumption-order"
                >
                  <option value="">No linked order</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.number} · {o.status} · {o.date}
                      {o.hasPriorConsumption ? ' (previously consumed)' : ''}
                    </option>
                  ))}
                </select>
              </label>

              {selectedOrder && selectedOrder.suborders.length > 0 && (
                <label className="admin-dialog__field admin-dialog__span-full">
                  <span className="admin-dialog__label">
                    Suborder <em>(optional)</em>
                  </span>
                  <select
                    className="admin-select"
                    value={suborder}
                    onChange={(e) => {
                      setSuborder(e.target.value);
                      setSubmitError('');
                    }}
                    disabled={busy}
                    data-testid="select-manual-consumption-suborder"
                  >
                    <option value="">Order level (no specific suborder)</option>
                    {selectedOrder.suborders.map((sid) => (
                      <option key={sid} value={sid}>
                        {sid}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label className="admin-dialog__field admin-dialog__span-full">
                <span className="admin-dialog__label">
                  Reason / notes <em>(required)</em>
                </span>
                <textarea
                  className="admin-input"
                  rows={3}
                  maxLength={2000}
                  placeholder="Describe why this manual allergen consumption is being recorded"
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setSubmitError('');
                    setErrors((prev) => ({ ...prev, reason: undefined }));
                  }}
                  disabled={busy}
                  data-testid="input-manual-consumption-reason"
                />
                {errors.reason && <small className="admin-dialog__error" role="alert">{errors.reason}</small>}
              </label>
            </form>
          )
        )}
      </div>
    </Dialog>
  );
}
