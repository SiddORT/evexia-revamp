import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { Eye, Paperclip } from 'lucide-react';
import AdminLayout, { useOrderBase, useOrderActions, useOrderPortal } from '../../components/orders/OrderPortalContext.jsx';
import KitsReferenceSelect from '../../components/admin/KitsReferenceSelect.jsx';
import { DownloadOrderFile, OrderFileList } from '../../components/orders/OrderFiles.jsx';
import { KIT_PRODUCTS, blankOrder, orderInput, downloadAttachment, attachmentBlob, updateOrder, request, uploadAttachment, validateAttachments, fileSize, loadKitsGST, paymentStatusLabel } from '../../services/serverKits.js';
import MasterFilePicker from '../../components/admin/MasterFilePicker.jsx';
import PrescriptionViewer from '../../components/immunotherapy/PrescriptionViewer.jsx';
import { blankPricing, calculateKitsPricing, pricingInput, moneyText, normalizeKitsAmount, sumKitsLineAmounts } from '../../services/kitsPricing.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import useOrderDraftNavigation from '../../components/orders/useOrderDraftNavigation.jsx';
import OrderApproval from '../../components/orders/OrderApproval.jsx';
import EffectiveDoctorDays from '../../components/orders/EffectiveDoctorDays.jsx';
import '../../kitsOrders.css';
import { kitsBusinessErrors } from '../../services/serverKits.js';
import useKitsDoctorMRSelection from '../../hooks/useKitsDoctorMRSelection.js';
import '../../orderEntry.css';

const Err = ({ id, text }) => (text ? <p className="kits-error" id={id} role="alert">{text}</p> : null);

function ContactSummary({ person, empty }) {
  if (!person) return <p className="kits-unavailable">{empty}</p>;
  const a = person.address || {};
  const street = [a.line1, a.line2].filter(Boolean).join(', ');
  const locality = [a.city, a.state, a.pincode].filter(Boolean).join(', ');
  const lines = [street, a.landmark ? `Landmark: ${a.landmark}` : '', locality, a.country].filter(Boolean);
  return <div className="kits-contact">
    <div className="kits-contact__identity">
      <p className="kits-contact__name">{person.name || '-'}</p>
      {person.phone && <p className="kits-contact__phone">{person.phone}</p>}
    </div>
    {lines.length > 0
      ? <address className="kits-contact__address">{lines.map((line, i) => <span key={i}>{line}</span>)}</address>
      : <p className="kits-unavailable">No address recorded.</p>}
  </div>;
}

function hydrate(o) {
  const b = blankOrder();
  const k = o.kit || {};
  return {
    ...b, orderFor: o.orderFor || 'doctor',
    doctorId: o.doctorId || o.doctor?.id || '', mrId: o.mrId || o.mr?.id || '', patientId: o.patientId || o.patient?.id || '',
    kit: { product: k.product || '', custom: k.custom || '', volume: k.volume == null ? '' : String(k.volume), quantity: k.quantity == null ? '' : String(k.quantity) },
    lancets: o.lancets == null ? '' : String(o.lancets), applicators: o.applicators == null ? '' : String(o.applicators), tray: o.tray == null ? '' : String(o.tray),
    shipping: o.shipping || 'doctor', remarks: o.remarks || '',
    other: { ...b.other, ...(o.other || {}), address: { ...b.other.address, ...(o.other?.address || {}) } },
    status: o.status, paymentStatus: o.paymentStatus, attachments: o.attachments || [],
  };
}

export default function KitsOrderEditor({ order: initialOrder }) {
  const [order, setOrder] = useState(initialOrder);
  const [decisionRecord, setDecisionRecord] = useState(order);
  const [reviewBusy, setReviewBusy] = useState(false);
  const can = useOrderActions('kits');
  const custom = useOrderActions('custom');
  const { portal } = useOrderPortal();
  const mrPortal = portal === 'mr';
  const BASE = useOrderBase('kits-consumables');
  const [, navigate] = useLocation();
  const { date } = useAdminDateFormatters();
  const [v, setV] = useState(() => hydrate(order));
  const [pricing, setPricing] = useState(() => (order.pricing ? { ...blankPricing(), ...pricingInput(order.pricing) } : blankPricing()));
  const [repriceRequested, setRepriceRequested] = useState(false);
  const [parking, setParking] = useState(order.businessParking == null ? '' : String(order.businessParking));
  const [po, setPo] = useState(order.poNumber || '');
  const [doctor, setDoctor] = useState(null), [mr, setMr] = useState(null);
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [errors, setErrors] = useState({}), [done, setDone] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [files, setFiles] = useState([]), [policy, setPolicy] = useState(null), [policyError, setPolicyError] = useState('');
  const uploads = useRef(new Map());
  const viewerOpener = useRef(null);
  const headingRef = useRef(null);
  const submission = useRef(null), saving = useRef(false), summaryRef = useRef(null);
  const [gstEvidence, setGSTEvidence] = useState(null), [gstError, setGSTError] = useState('');
  const [gstReload, setGSTReload] = useState(0);
  const tax = order.pricing ? order.pricing.taxPercentage : gstEvidence?.rate;
  const set = (p) => setV((c) => ({ ...c, ...p }));
  const assignment = useKitsDoctorMRSelection({ values: v, patch: set, doctor, setDoctor, setMR: setMr, requester: request });
  useEffect(() => {
    if (mrPortal || order.pricing) return undefined;
    const controller = new AbortController();
    setGSTEvidence(null); setGSTError('');
    loadKitsGST(order.id, controller.signal).then(setGSTEvidence)
      .catch((cause) => { if (!controller.signal.aborted) setGSTError(cause.message); });
    return () => controller.abort();
  }, [order.id, mrPortal, Boolean(order.pricing), gstReload]);
  const protectedOk = Boolean(can.edit && (mrPortal ? order.mrEditable : can.canEditRecord(order)));
  useEffect(() => {
    if (!can.upload_attachment) return undefined;
    const controller = new AbortController();
    request('/policy', { signal: controller.signal }).then(setPolicy)
      .catch((cause) => { if (!controller.signal.aborted) setPolicyError(cause.message); });
    return () => controller.abort();
  }, [can.upload_attachment]);

  const initialDraft = useRef(JSON.stringify({ v, pricing, parking, po }));
  const leaveDialog = useOrderDraftNavigation({
    dirty: !done && (repriceRequested || files.length > 0 || initialDraft.current !== JSON.stringify({ v, pricing, parking, po })),
    pending: busy || assignment.pending || uncertain || reviewBusy,
    onBlocked: () => setErrors({ save: 'Keep this draft open and retry the unchanged submission to confirm its outcome.' }),
  });

  const setKit = (p) => setV((c) => ({ ...c, kit: { ...c.kit, ...p } }));
  const setP = (p) => setPricing((c) => ({ ...c, ...p }));
  const frozen = busy || uncertain || reviewBusy || done;
  const itemChanged = ['kit', 'lancets', 'applicators', 'tray'].some((key) => JSON.stringify(v[key]) !== JSON.stringify(order[key]));
  const pricingChanged = repriceRequested || JSON.stringify(pricingInput(pricing)) !== JSON.stringify(pricingInput(order.pricing || blankPricing()))
    || (Boolean(order.pricing) && itemChanged);
  const parkingChanged = parking !== (order.businessParking == null ? '' : String(order.businessParking));
  // Omission preserves immutable invoice evidence on Parking/PO-only saves.
  const financialValues = {
    ...(pricingChanged ? { pricing: pricingInput(pricing), ...(!order.pricing ? { gstEvidence } : {}) } : {}),
    ...(parkingChanged ? { businessParking: parking === '' ? null : parking } : {}),
    ...(po !== (order.poNumber || '') ? { poNumber: po } : {}),
  };

  const calc = useMemo(() => {
    if (!pricingChanged) return { snap: order.pricing || null, error: '' };
    try { return { snap: calculateKitsPricing(v, pricing, tax), error: '' }; }
    catch (e) { return { snap: null, error: e.message || 'Enter valid rates.' }; }
  }, [v, pricing, tax, pricingChanged, order.pricing]);
  const snap = calc.snap;
  const L = snap?.lineAmounts || {};
  const itemsSubtotal = snap ? sumKitsLineAmounts(snap.lineAmounts) : null;

  const doctorChanged = v.doctorId !== order.doctorId;
  const mrChanged = v.mrId !== (order.mrId || '');
  const recipient = v.shipping === 'other' ? null
    : v.shipping === order.shipping && !(v.shipping === 'doctor' ? doctorChanged : mrChanged) ? order.recipient
      : v.shipping === 'mr' ? (v.mrId ? mr || (!mrChanged ? order.mr : null) : null)
        : (v.doctorId ? doctor || (!doctorChanged ? order.doctor : null) : null);
  const billing = doctorChanged ? doctor : (order.billing || order.doctor);

  async function save() {
    if (saving.current || assignment.pending || reviewBusy || done || !protectedOk) return;
    if (!submission.current) {
      const e = kitsBusinessErrors(v);
      if (!mrPortal) {
        try { if (parking !== '') normalizeKitsAmount(parking); } catch { e.parking = 'Enter Business Parking as a non-negative amount up to 999999999.99; 0 is valid. Leave blank for unavailable contributions.'; }
        if (calc.error) e.pricing = calc.error;
      }
      if (Object.keys(e).length) {
        setErrors(e);
        requestAnimationFrame(() => {
          const first = Object.keys(e)[0];
          const field = document.getElementById(first.startsWith('other-') ? `kito-o-${first.slice(6)}` : `kito-${first}`);
          (field || summaryRef.current)?.focus();
        });
        return;
      }
    }
    saving.current = true; setBusy(true); setErrors({});
    try {
      if (!submission.current) {
        const attachments = [...v.attachments];
        for (const file of files) {
          if (!uploads.current.has(file)) uploads.current.set(file, await uploadAttachment(file));
          attachments.push(uploads.current.get(file));
        }
        submission.current = { ...orderInput({ ...v, attachments }), ...(!mrPortal ? financialValues : {}), expected_version: order.version, idempotencyKey: crypto.randomUUID() };
      }
      await updateOrder(order.id, submission.current);
      submission.current = null; setUncertain(false); setDone(true);
      navigate(`${BASE}/${order.id}`);
    } catch (error) {
      const keep = uncertain || Boolean(error.ambiguous);
      setUncertain(keep);
      if (!keep) submission.current = null;
      setErrors({ [error.stage || 'save']: error.message || 'Order was not saved. Your draft is preserved; retry.' });
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally { saving.current = false; setBusy(false); }
  }

  const errList = Object.entries(errors).filter(([, m]) => m);
  const rate = (key, label) => <input aria-label={`${label} rate (INR per unit)`} inputMode="decimal" value={pricing[key] ?? ''} onChange={(e) => setP({ [key]: e.target.value })} placeholder="Not entered" />;
  const count = (k, label) => <input aria-label={`${label} count`} inputMode="numeric" value={v[k]} onChange={(e) => set({ [k]: e.target.value })} placeholder="Count" />;
  const isDirty = repriceRequested || files.length > 0 || initialDraft.current !== JSON.stringify({ v, pricing, parking, po });
  const decisionProps = {
    kind: 'kits',
    order: decisionRecord,
    request,
    editing: true,
    proposedValues: { ...orderInput(v), ...(!mrPortal ? financialValues : {}) },
    dirty: isDirty,
    blocked: busy || assignment.pending || uncertain || done,
    onLockChange: setReviewBusy,
    onApproved: (saved) => {
      setDecisionRecord(saved);
      if (!files.length && !repriceRequested && initialDraft.current === JSON.stringify({ v, pricing, parking, po })) {
        const next = { ...v, status: saved.status, paymentStatus: saved.paymentStatus };
        setOrder(saved); setV(next); initialDraft.current = JSON.stringify({ v: next, pricing, parking, po });
      }
    },
  };
  const decisionReview = <OrderApproval {...decisionProps} />;
  const decisionHeaderActions = <OrderApproval {...decisionProps} presentation="header-actions" returnFocusRef={headingRef} />;

  const canEditParking = Boolean(custom.kits_parking && order.parkingEditable);
  const otherAddressField = (k, label, full = false) => (
    <div className={`kits-field${full ? ' kito-other-full' : ''}`} key={k}>
      <label htmlFor={`kito-o-${k}`}>{label}</label>
      <input id={`kito-o-${k}`} aria-invalid={Boolean(errors[`other-${k}`])} aria-describedby={errors[`other-${k}`] ? `kito-error-other-${k}` : undefined}
        value={v.other.address[k]} onChange={(e) => set({ other: { ...v.other, address: { ...v.other.address, [k]: e.target.value } } })} />
    </div>
  );

  return <AdminLayout title="Kits & Consumables" breadcrumb={{ label: order.number }}><div className="kits order-entry kits-entry kito">
    <div className="admin-page-head kits-saved__head">
      <div>
        <h1 ref={headingRef} tabIndex={-1}>Edit Order {order.number}</h1>
        <div className="kits-saved__meta">
          <span className="kits-saved__meta-date">Ordered {date(order.date)}</span>
          <span className="kits-pill kits-pill--status" data-testid="kits-editor-status">{decisionRecord.status}</span>
          <span className="kits-pill kits-pill--payment">Payment: {paymentStatusLabel(decisionRecord)}</span>
          {!mrPortal && order.irn && <span className="kits-pill kits-pill--irn" data-testid="text-order-irn"><strong>IRN Number:</strong> {order.irn.number}</span>}
        </div>
      </div>
      <div className="kits-actions-top">
        {!mrPortal && decisionHeaderActions}
        <button type="button" className="admin-button" disabled={!protectedOk || busy || assignment.pending || reviewBusy || done} onClick={save}>{busy ? 'Saving…' : uncertain ? 'Retry unchanged save' : 'Save changes'}</button>
        {!busy && !uncertain && !done && <Link href={`${BASE}/${order.id}`} className="admin-button admin-button--secondary">Cancel</Link>}
      </div>
    </div>
    {!protectedOk && <p role="alert" className="kits-error">This order cannot be edited by your account. Your draft is preserved.</p>}
    {mrPortal && <EffectiveDoctorDays doctorId={v.doctorId} request={request} compact />}
    {mrPortal && decisionReview}
    {done && <p role="status" className="kito-done">Order saved. <Link href={`${BASE}/${order.id}`} className="kits-link">View order</Link></p>}
    {errList.length > 0 && <div className="kits-errors" role="alert" tabIndex={-1} ref={summaryRef}><strong>{errors.save ? 'Order save needs attention' : 'Fix before saving'}</strong>
      <ul>{errList.map(([k, m]) => <li key={k} id={`kito-error-${k}`}>{k === 'remarks' ? 'Remarks: ' : k.startsWith('other-') ? `Other recipient ${k.slice(6)}: ` : ''}{m}</li>)}</ul>
      <a href={`${BASE}/${order.id}`} target="_blank" rel="noopener noreferrer" className="kits-link">Compare saved order in a separate tab (keeps this draft)</a></div>}
    <fieldset className="kits-layout kits-form-fields" disabled={!protectedOk || frozen}>
      <div className="kits-main">
        <section className="admin-panel kits-panel" aria-labelledby="kito-items">
          <h2 id="kito-items">Order details</h2>
          <div className="kito-order-for">
            <label className="kits-field">Order for
              <select value={v.orderFor} onChange={(e) => set({ orderFor: e.target.value })}>
                <option value="doctor">Doctor</option>
                <option value="mr">MR</option>
              </select>
            </label>
          </div>
          <div className="kito-subsection">
            <h3 className="kito-sub">Items{!mrPortal ? ' and rates' : ''}</h3>
            <div className="kito-scroll" tabIndex={0} role="region" aria-label="Order items and rates">
              <table className={`kito-table${mrPortal ? ' kito-table--mr' : ''}`}>
                <thead>
                  <tr>
                    <th scope="col">Test</th>
                    <th scope="col">Products</th>
                    <th scope="col">ml</th>
                    <th scope="col">Quantity</th>
                    {!mrPortal && <><th scope="col">Rate</th><th scope="col" className="kito-cell--amount">Line amount</th></>}
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <th scope="row">Stallergo Skin Prick Kit</th>
                    <td>
                      <div className="kito-product-cell">
                        <select aria-label="Kit product" value={v.kit.product} onChange={(e) => setKit(e.target.value ? { product: e.target.value, custom: e.target.value === 'Customized' ? v.kit.custom : '' } : { product: '', custom: '', volume: '', quantity: '' })}>
                          <option value="">No kit</option>
                          {KIT_PRODUCTS.map((p) => <option key={p}>{p}</option>)}
                        </select>
                        {v.kit.product === 'Customized' && <input aria-label="Custom value" placeholder="Custom value" value={v.kit.custom} onChange={(e) => setKit({ custom: e.target.value })} />}
                      </div>
                    </td>
                    <td><input aria-label="Kit volume (ml)" inputMode="decimal" value={v.kit.volume} onChange={(e) => setKit({ volume: e.target.value })} placeholder="ml" /></td>
                    <td><input aria-label="Kit quantity" inputMode="numeric" value={v.kit.quantity} onChange={(e) => setKit({ quantity: e.target.value })} placeholder="Qty" /></td>
                    {!mrPortal && <><td>{rate('kitRate', 'Kit')}</td><td className="kito-cell--amount">{L.kit ? moneyText(L.kit) : '—'}</td></>}
                  </tr>
                  {[['lancets', 'Lancets', 'lancetsRate'], ['applicators', 'Applicators', 'applicatorsRate'], ['tray', 'Tray', 'trayRate']].map(([k, l, r]) =>
                    <tr key={k}>
                      <th scope="row">{l}</th>
                      <td className="kito-cell--muted">—</td>
                      <td className="kito-cell--muted">—</td>
                      <td>{count(k, l)}</td>
                      {!mrPortal && <><td>{rate(r, l)}</td><td className="kito-cell--amount">{L[k] ? moneyText(L[k]) : '—'}</td></>}
                    </tr>)}
                </tbody>
                {!mrPortal && <tfoot>
                  <tr data-testid="kits-editor-items-total">
                    <th scope="row" colSpan={5}>Total</th>
                    <td className="kito-cell--amount">{itemsSubtotal != null ? moneyText(itemsSubtotal) : '—'}</td>
                  </tr>
                </tfoot>}
              </table>
            </div>
          </div>
          {!mrPortal && <div className="kito-pricing-block">
            <h3 className="kito-sub">Pricing and totals</h3>
            {calc.error && <Err text={calc.error} />}
            {order.pricingNeedsReview && <p className="kito-status-note" role="status">Saved item changes need pricing review. Parking-only saves do not reprice this invoice.
              {' '}<button type="button" className="kits-link" disabled={frozen || repriceRequested}
                onClick={() => setRepriceRequested(true)}>Review and recalculate invoice pricing</button></p>}
            {!order.pricing && <div className="kito-gst-bar">
              {(gstError || !gstEvidence) && <p role={gstError ? 'alert' : 'status'}>{gstError || 'Loading GST…'}</p>}
              <button type="button" className="kits-link" disabled={frozen} onClick={() => setGSTReload((n) => n + 1)}>Refresh GST</button>
            </div>}
            <div className="kito-fin">
              <div className="kits-field"><label htmlFor="kito-fwd">Forwarding charges</label><input id="kito-fwd" inputMode="decimal" value={pricing.forwardingCharges} onChange={(e) => setP({ forwardingCharges: e.target.value })} placeholder="0.00" /></div>
              <div className="kits-field"><label htmlFor="kito-dv">Discount</label><div className="kito-disc"><input id="kito-dv" inputMode="decimal" value={pricing.discountValue} onChange={(e) => setP({ discountValue: e.target.value })} placeholder="0" />
                <select aria-label="Discount type" value={pricing.discountType} onChange={(e) => setP({ discountType: e.target.value })}><option value="percent">%</option><option value="inr">Fixed INR</option></select></div></div>
            </div>
            <dl className="kpr-totals kito-totals" aria-live="polite" data-testid="kits-editor-totals">
              {[['Gross including forwarding', 'gross'], ['Order discount', 'discountAmount'], ['Discounted value', 'discounted'], ['Taxable value', 'taxable'], [tax == null ? 'GST unavailable' : `GST (${tax}%)`, 'gst']].map(([l, k]) => <div key={k}><dt>{l}</dt><dd>{snap ? moneyText(snap[k]) : '—'}</dd></div>)}
              <div className="kpr-total"><dt>Total amount</dt><dd>{snap ? moneyText(snap.total) : '—'}</dd></div>
            </dl>
          </div>}
        </section>
        <section className="admin-panel kits-panel" aria-labelledby="kito-more"><h2 id="kito-more">Remarks and attachments</h2>
          <div className="kits-field"><label htmlFor="kito-remarks">Remarks</label><textarea id="kito-remarks" aria-invalid={Boolean(errors.remarks)} aria-describedby={errors.remarks ? 'kito-error-remarks' : undefined} rows={3} maxLength={4000} value={v.remarks} onChange={(e) => set({ remarks: e.target.value })} /></div>
          <div className="kito-subsection">
            <h3 className="kito-sub">Retained attachments</h3>
            <OrderFileList empty="No attachments saved.">{(v.attachments || []).map((f) => <DownloadOrderFile key={f.id} file={f} allowed={can.read_attachment} download={downloadAttachment} status="Saved attachment, retained" locked
              actions={protectedOk && can.read_attachment && !f.restricted && f.state === 'verified'
                ? <button type="button" className="admin-button admin-button--secondary" onClick={(event) => { viewerOpener.current = event.currentTarget; setViewing(f); }} aria-label={`View ${f.name}`}><Eye size={15} aria-hidden="true" />View</button>
                : null} />)}</OrderFileList>
          </div>
          {can.upload_attachment && <div className="kits-field"><span>Add attachments (optional)</span>
            <MasterFilePicker id="kito-new-files" icon={Paperclip} multiple disabled={!policy || frozen} accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" aria-label="Add private attachments" onChange={(event) => {
              const selected = [...event.target.files]; event.target.value = '';
              const problem = validateAttachments(selected, [...v.attachments, ...files])
                || (selected.some((file) => !policy.types.includes(file.type) || file.size > policy.maxBytes) ? `Choose supported files up to ${fileSize(policy.maxBytes)} each.` : '')
                || (v.attachments.length + files.length + selected.length > policy.maxFiles ? `Use at most ${policy.maxFiles} attachments.` : '');
              if (problem) setErrors((current) => ({ ...current, upload: problem }));
              else { setFiles((current) => [...current, ...selected]); setErrors((current) => ({ ...current, upload: undefined })); }
            }}>Choose PDF or image files</MasterFilePicker>
            {policyError && <p role="alert">{policyError} <button type="button" className="kits-link" onClick={() => request('/policy').then((value) => { setPolicy(value); setPolicyError(''); }).catch((cause) => setPolicyError(cause.message))}>Retry upload policy</button></p>}
            {files.length > 0 && <ul className="kits-files">{files.map((file, index) => <li key={index}>{file.name} <button type="button" className="kits-link" disabled={uploads.current.has(file)} onClick={() => setFiles((current) => current.filter((_, i) => i !== index))} aria-label={`Remove selected ${file.name}`}>{uploads.current.has(file) ? 'Verified upload retained' : 'Remove'}</button></li>)}</ul>}
          </div>}
        </section>
        {!mrPortal && <section className="admin-panel kits-panel" aria-labelledby="kito-bp"><h2 id="kito-bp">Parking and PO</h2>
          <div className="kits-grid">
            {canEditParking && <div className="kits-field"><label htmlFor="kito-parking">Business Parking (INR)</label><input id="kito-parking" inputMode="decimal" aria-invalid={Boolean(errors.parking)} aria-describedby={errors.parking ? 'kito-error-parking' : undefined} value={parking} onChange={(e) => setParking(e.target.value)} placeholder="Not entered" /></div>}
            <div className="kits-field"><label htmlFor="kito-po">PO Number (optional)</label><input id="kito-po" maxLength={200} value={po} onChange={(e) => setPo(e.target.value)} placeholder="Enter PO number" /></div>
          </div>
        </section>}
      </div>
      <div className="kits-side">
        <section className="admin-panel kits-panel" aria-labelledby="kito-people"><h2 id="kito-people">Doctor details</h2>
          <div className="kito-people-grid">
            <KitsReferenceSelect historicalPerson={order.doctor} showClearAction={false} disabled={frozen} id="kito-doctorId" kind="doctors" label="Doctor (billing)" value={v.doctorId}
              onChange={(x, person) => mrPortal ? set({ doctorId: x }) : assignment.selectDoctor(x, person)} onPerson={setDoctor} />
            {mrPortal ? <label className="kits-field">MR<input readOnly value={order.mr?.name || ''} /></label> : <KitsReferenceSelect historicalPerson={order.mr} showClearAction={false} disabled={frozen} id="kito-mrId" kind="mrs" label="MR" value={v.mrId} onChange={assignment.selectMR} onPerson={setMr} />}
            {!mrPortal && assignment.message && <p className="kits-hint" role="status">{assignment.message}</p>}
            {!mrPortal && assignment.pending && <p className="kits-hint" role="status">Checking the current Doctor–MR assignment…</p>}
            <KitsReferenceSelect historicalPerson={order.patient} showClearAction={false} disabled={frozen} id="kito-patientId" kind="patients" label="Patient (optional)" value={v.patientId} onChange={(x) => set({ patientId: x })} />
          </div>
        </section>
        <section className="admin-panel kits-panel" aria-labelledby="kito-ship"><h2 id="kito-ship">Shipping details</h2>
          <fieldset className="kits-radios"><legend>Ship to</legend>
            {[['doctor', 'Doctor'], ['mr', 'MR'], ['other', 'Other']].map(([s, l]) => <label key={s}><input type="radio" name="kito-ship" checked={v.shipping === s} onChange={() => set({ shipping: s })} />{l}</label>)}</fieldset>
          {(v.shipping === 'other' || Object.keys(errors).some((key) => key.startsWith('other-'))) ? <div className="kito-other-form">
            <div className="kito-other-group">
              <p className="kito-other-label">Recipient contact</p>
              <div className="kito-other-grid">
                {[['name', 'Name'], ['phone', 'Phone no.']].map(([k, l]) => <div className="kits-field" key={k}><label htmlFor={`kito-o-${k}`}>{l}</label><input id={`kito-o-${k}`} aria-invalid={Boolean(errors[`other-${k}`])} aria-describedby={errors[`other-${k}`] ? `kito-error-other-${k}` : undefined} value={v.other[k]} onChange={(e) => set({ other: { ...v.other, [k]: e.target.value } })} /></div>)}
              </div>
            </div>
            <div className="kito-other-group">
              <p className="kito-other-label">Delivery address</p>
              <div className="kito-other-grid">
                {otherAddressField('line1', 'Address line 1', true)}
                {otherAddressField('line2', 'Address line 2')}
                {otherAddressField('landmark', 'Landmark')}
                {otherAddressField('city', 'City')}
                {otherAddressField('state', 'State')}
                {otherAddressField('pincode', 'Pincode')}
                {otherAddressField('country', 'Country')}
              </div>
            </div>
          </div>
            : <ContactSummary person={recipient} empty="Address unavailable." />}
        </section>
        <section className="admin-panel kits-panel kits-saved__billing" aria-labelledby="kito-bill"><h2 id="kito-bill">Billing details</h2><p className="kits-hint">Always the billing doctor, independent of shipping.</p><ContactSummary person={billing} empty="Billing doctor unavailable." /></section>
      </div>
    </fieldset>
    {protectedOk && can.read_attachment && viewing && <PrescriptionViewer file={viewing} load={attachmentBlob} download={downloadAttachment} allowed={can.read_attachment} documentLabel="Attachment" returnFocusRef={viewerOpener} onClose={() => setViewing(null)} />}
    {leaveDialog}
  </div></AdminLayout>;
}
