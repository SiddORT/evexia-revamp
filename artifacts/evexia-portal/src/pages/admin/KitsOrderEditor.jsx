import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, Eye, Paperclip } from 'lucide-react';
import AdminLayout, { useOrderBase, useOrderActions, useOrderPortal } from '../../components/orders/OrderPortalContext.jsx';
import KitsReferenceSelect from '../../components/admin/KitsReferenceSelect.jsx';
import { DownloadOrderFile, OrderFileList } from '../../components/orders/OrderFiles.jsx';
import { KIT_PRODUCTS, blankOrder, orderInput, downloadAttachment, attachmentBlob, updateOrder, request, uploadAttachment, validateAttachments, fileSize, loadKitsGST } from '../../services/serverKits.js';
import MasterFilePicker from '../../components/admin/MasterFilePicker.jsx';
import PrescriptionViewer from '../../components/immunotherapy/PrescriptionViewer.jsx';
import { blankPricing, calculateKitsPricing, pricingInput, moneyText, normalizeKitsAmount } from '../../services/kitsPricing.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import useOrderDraftNavigation from '../../components/orders/useOrderDraftNavigation.jsx';
import OrderApproval from '../../components/orders/OrderApproval.jsx';
import EffectiveDoctorDays from '../../components/orders/EffectiveDoctorDays.jsx';
import '../../kitsOrders.css';
import { kitsBusinessErrors } from '../../services/serverKits.js';
import '../../orderEntry.css';

const Err = ({ id, text }) => (text ? <p className="kits-error" id={id} role="alert">{text}</p> : null);

function Facts({ person, empty }) {
  if (!person) return <p className="kits-unavailable">{empty}</p>;
  const a = person.address || {};
  const rows = [['Name', person.name], ['Phone no.', person.phone], ['Address line 1', a.line1], ['Address line 2', a.line2], ['Landmark', a.landmark], ['Country', a.country], ['State', a.state], ['City', a.city], ['Pincode', a.pincode]];
  return <dl className="kits-facts">{rows.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x || '-'}</dd></div>)}</dl>;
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
  const submission = useRef(null), saving = useRef(false), summaryRef = useRef(null);
  const [gstEvidence, setGSTEvidence] = useState(null), [gstError, setGSTError] = useState('');
  const [gstReload, setGSTReload] = useState(0);
  const tax = order.pricing ? order.pricing.taxPercentage : gstEvidence?.rate;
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
    pending: busy || uncertain || reviewBusy,
    onBlocked: () => setErrors({ save: 'Keep this draft open and retry the unchanged submission to confirm its outcome.' }),
  });

  const set = (p) => setV((c) => ({ ...c, ...p }));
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

  const doctorChanged = v.doctorId !== order.doctorId;
  const mrChanged = v.mrId !== (order.mrId || '');
  const recipient = v.shipping === 'other' ? null
    : v.shipping === order.shipping && !(v.shipping === 'doctor' ? doctorChanged : mrChanged) ? order.recipient
      : v.shipping === 'mr' ? (v.mrId ? mr || (!mrChanged ? order.mr : null) : null)
        : (v.doctorId ? doctor || (!doctorChanged ? order.doctor : null) : null);
  const billing = doctorChanged ? doctor : (order.billing || order.doctor);

  async function save() {
    if (saving.current || reviewBusy || done || !protectedOk) return;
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
  const decisionReview = <OrderApproval kind="kits" order={decisionRecord} request={request} editing
    proposedValues={{ ...orderInput(v), ...(!mrPortal ? financialValues : {}) }}
    dirty={repriceRequested || files.length > 0 || initialDraft.current !== JSON.stringify({ v, pricing, parking, po })}
    blocked={busy || uncertain || done} onLockChange={setReviewBusy} onApproved={(saved) => {
      setDecisionRecord(saved);
      if (!files.length && initialDraft.current === JSON.stringify({ v, pricing, parking, po })) {
        const next = { ...v, status: saved.status, paymentStatus: saved.paymentStatus };
        setOrder(saved); setV(next); initialDraft.current = JSON.stringify({ v: next, pricing, parking, po });
      }
    }} />;

  return <AdminLayout title="KITS & CONSUMABLES" breadcrumb={{ label: order.number }}><div className="kits order-entry kits-entry kito">
    <div className="admin-page-head"><div><h1>Edit order {order.number}</h1>
      {mrPortal && <p className="admin-page-head__description">Saved date: {date(order.date)}. Historical people, shipping and billing stay as saved unless you change them.</p>}</div>
      <Link href={`${BASE}/${order.id}`} className="admin-button admin-button--secondary"><ArrowLeft size={15} aria-hidden="true" />Back</Link></div>
    {!protectedOk && <p role="alert" className="kits-error">This order cannot be edited by your account. Your draft is preserved.</p>}
    {mrPortal && <EffectiveDoctorDays doctorId={v.doctorId} request={request} />}
    {mrPortal && decisionReview}
    {done && <p role="status" className="kito-done">Order saved. <Link href={`${BASE}/${order.id}`} className="kits-link">View order</Link></p>}
    {errList.length > 0 && <div className="kits-errors" role="alert" tabIndex={-1} ref={summaryRef}><strong>{errors.save ? 'Order save needs attention' : 'Fix before saving'}</strong>
      <ul>{errList.map(([k, m]) => <li key={k} id={`kito-error-${k}`}>{k === 'remarks' ? 'Remarks: ' : k.startsWith('other-') ? `Other recipient ${k.slice(6)}: ` : ''}{m}</li>)}</ul>
      <a href={`${BASE}/${order.id}`} target="_blank" rel="noopener noreferrer" className="kits-link">Compare saved order in a separate tab (keeps this draft)</a></div>}
    <fieldset className="kits-layout kits-form-fields" disabled={!protectedOk || frozen}>
      <div className="kits-main">
        <section className="admin-panel kits-panel" aria-labelledby="kito-items"><h2 id="kito-items">Order details</h2>
          <label className="kits-field">Order for<select value={v.orderFor} onChange={(e) => set({ orderFor: e.target.value })}><option value="doctor">Doctor</option><option value="mr">MR</option></select></label>
          <div className="kito-scroll" tabIndex={0} role="region" aria-label="Order items and rates">
            <table className="kito-table"><thead><tr><th>Test</th><th>Products</th><th>ml</th><th>Quantity</th>{!mrPortal && <><th>Rate</th><th>Line amount</th></>}</tr></thead>
              <tbody>
                <tr><th scope="row">Stallergo Skin Prick Kit</th>
                  <td><select aria-label="Kit product" value={v.kit.product} onChange={(e) => setKit(e.target.value ? { product: e.target.value, custom: e.target.value === 'Customized' ? v.kit.custom : '' } : { product: '', custom: '', volume: '', quantity: '' })}><option value="">No kit</option>{KIT_PRODUCTS.map((p) => <option key={p}>{p}</option>)}</select>
                    {v.kit.product === 'Customized' && <input aria-label="Custom value" value={v.kit.custom} onChange={(e) => setKit({ custom: e.target.value })} />}</td>
                  <td><input aria-label="Kit volume (ml)" inputMode="decimal" value={v.kit.volume} onChange={(e) => setKit({ volume: e.target.value })} /></td>
                  <td><input aria-label="Kit quantity" inputMode="numeric" value={v.kit.quantity} onChange={(e) => setKit({ quantity: e.target.value })} /></td>
                  {!mrPortal && <><td>{rate('kitRate', 'Kit')}</td><td>{L.kit ? moneyText(L.kit) : '-'}</td></>}</tr>
                {[['lancets', 'Lancets', 'lancetsRate'], ['applicators', 'Applicators', 'applicatorsRate'], ['tray', 'Tray', 'trayRate']].map(([k, l, r]) =>
                  <tr key={k}><th scope="row">{l}</th><td>{count(k, l)}</td><td /><td />{!mrPortal && <><td>{rate(r, l)}</td><td>{L[k] ? moneyText(L[k]) : '-'}</td></>}</tr>)}
              </tbody></table></div>
          {!mrPortal && <>{calc.error && <Err text={calc.error} />}
           {order.pricingNeedsReview && <p role="status">Saved item changes need pricing review. Parking-only saves do not reprice this invoice.
             {' '}<button type="button" className="kits-link" disabled={frozen || repriceRequested}
               onClick={() => setRepriceRequested(true)}>Review and recalculate invoice pricing</button></p>}
          {!order.pricing && <div>
            {(gstError || !gstEvidence) && <p role={gstError ? 'alert' : 'status'}>{gstError || 'Loading GST…'}</p>}
            <button type="button" className="kits-link" disabled={frozen} onClick={() => setGSTReload((n) => n + 1)}>Refresh GST</button></div>}
          <div className="kito-fin">
            <div className="kits-field"><label htmlFor="kito-fwd">Forwarding charges</label><input id="kito-fwd" inputMode="decimal" value={pricing.forwardingCharges} onChange={(e) => setP({ forwardingCharges: e.target.value })} /></div>
            <div className="kits-field"><label htmlFor="kito-dv">Discount</label><div className="kito-disc"><input id="kito-dv" inputMode="decimal" value={pricing.discountValue} onChange={(e) => setP({ discountValue: e.target.value })} />
              <select aria-label="Discount type" value={pricing.discountType} onChange={(e) => setP({ discountType: e.target.value })}><option value="percent">%</option><option value="inr">Fixed INR</option></select></div></div>
          </div>
          <dl className="kpr-totals" aria-live="polite" data-testid="kits-editor-totals">
            {[['Gross including forwarding', 'gross'], ['Order discount', 'discountAmount'], ['Discounted value', 'discounted'], ['Taxable value', 'taxable'], [tax == null ? 'GST unavailable' : `GST (${tax}%)`, 'gst']].map(([l, k]) => <div key={k}><dt>{l}</dt><dd>{snap ? moneyText(snap[k]) : '-'}</dd></div>)}
            <div className="kpr-total"><dt>Total amount</dt><dd>{snap ? moneyText(snap.total) : '-'}</dd></div></dl>
          </>}
        </section>
        <section className="admin-panel kits-panel" aria-labelledby="kito-more"><h2 id="kito-more">Remarks and attachments</h2>
          <div className="kits-field"><label htmlFor="kito-remarks">Remarks</label><textarea id="kito-remarks" aria-invalid={Boolean(errors.remarks)} aria-describedby={errors.remarks ? 'kito-error-remarks' : undefined} rows={3} maxLength={4000} value={v.remarks} onChange={(e) => set({ remarks: e.target.value })} /></div>
          <h3 className="kito-sub">Retained attachments</h3>
          <OrderFileList empty="No attachments saved.">{(v.attachments || []).map((f) => <DownloadOrderFile key={f.id} file={f} allowed={can.read_attachment} download={downloadAttachment} status="Saved attachment, retained" locked
            actions={protectedOk && can.read_attachment && !f.restricted && f.state === 'verified'
              ? <button type="button" className="admin-button admin-button--secondary" onClick={(event) => { viewerOpener.current = event.currentTarget; setViewing(f); }} aria-label={`View ${f.name}`}><Eye size={15} aria-hidden="true" />View</button>
              : null} />)}</OrderFileList>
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
            {custom.kits_parking && order.parkingEditable && <div className="kits-field"><label htmlFor="kito-parking">Business Parking (INR)</label><input id="kito-parking" inputMode="decimal" aria-invalid={Boolean(errors.parking)} aria-describedby="kito-parking-hint" value={parking} onChange={(e) => setParking(e.target.value)} placeholder="Not entered" /></div>}
            <div className="kits-field"><label htmlFor="kito-po">PO Number (optional)</label><input id="kito-po" maxLength={200} value={po} onChange={(e) => setPo(e.target.value)} placeholder="Enter PO number" /></div>
           </div><p id="kito-parking-hint" className="kits-hint">Independently entered contribution basis, never an invoice charge or deduction. Blank means unavailable; 0 is a real amount.</p></section>}
      </div>
      <div className="kits-side">
        <section className="admin-panel kits-panel"><h2>Doctor details</h2>
          <div className="kits-grid">
            <KitsReferenceSelect historicalPerson={order.doctor} showClearAction={false} disabled={frozen} id="kito-doctorId" kind="doctors" label="Doctor (billing)" value={v.doctorId} onChange={(x) => set({ doctorId: x })} onPerson={setDoctor} />
            {mrPortal ? <label className="kits-field">MR<input readOnly value={order.mr?.name || ''} /></label> : <KitsReferenceSelect historicalPerson={order.mr} disabled={frozen} id="kito-mrId" kind="mrs" label="MR" value={v.mrId} onChange={(x) => set({ mrId: x })} onPerson={setMr} />}
            <KitsReferenceSelect historicalPerson={order.patient} disabled={frozen} id="kito-patientId" kind="patients" label="Patient (optional)" value={v.patientId} onChange={(x) => set({ patientId: x })} />
            <p className="kits-hint">Saved: {order.doctor?.name || '-'} / MR {order.mr?.name || 'none'} / Patient {order.patient?.name || 'none'}. Only a changed selection replaces the historical person.</p>
          </div></section>
        <section className="admin-panel kits-panel"><h2>Shipping details</h2>
          <fieldset className="kits-radios"><legend>Ship to</legend>
            {[['doctor', 'Doctor'], ['mr', 'MR'], ['other', 'Other']].map(([s, l]) => <label key={s}><input type="radio" name="kito-ship" checked={v.shipping === s} onChange={() => set({ shipping: s })} />{l}</label>)}</fieldset>
          {(v.shipping === 'other' || Object.keys(errors).some((key) => key.startsWith('other-'))) ? <div className="kits-grid">{[['name', 'Name'], ['phone', 'Phone no.']].map(([k, l]) => <div className="kits-field" key={k}><label htmlFor={`kito-o-${k}`}>{l}</label><input id={`kito-o-${k}`} aria-invalid={Boolean(errors[`other-${k}`])} aria-describedby={errors[`other-${k}`] ? `kito-error-other-${k}` : undefined} value={v.other[k]} onChange={(e) => set({ other: { ...v.other, [k]: e.target.value } })} /></div>)}
            {[['line1', 'Address line 1'], ['line2', 'Address line 2'], ['landmark', 'Landmark'], ['country', 'Country'], ['state', 'State'], ['city', 'City'], ['pincode', 'Pincode']].map(([k, l]) => <div className="kits-field" key={k}><label htmlFor={`kito-o-${k}`}>{l}</label><input id={`kito-o-${k}`} aria-invalid={Boolean(errors[`other-${k}`])} aria-describedby={errors[`other-${k}`] ? `kito-error-other-${k}` : undefined} value={v.other.address[k]} onChange={(e) => set({ other: { ...v.other, address: { ...v.other.address, [k]: e.target.value } } })} /></div>)}</div>
            : <Facts person={recipient} empty="Address unavailable." />}
        </section>
        <section className="admin-panel kits-panel"><h2>Billing details</h2><p className="kits-hint">Always the billing doctor, independent of shipping.</p><Facts person={billing} empty="Billing doctor unavailable." /></section>
      </div>
    </fieldset>
    {!mrPortal && <section className="admin-panel kits-panel" aria-labelledby="kito-decision">
      <h2 id="kito-decision">Order review</h2>
      {decisionReview}
    </section>}
    <div className="kits-actions"><button type="button" className="admin-button" disabled={!protectedOk || busy || reviewBusy || done} onClick={save}>{busy ? 'Saving…' : uncertain ? 'Retry unchanged save' : 'Save changes'}</button>
      {!busy && !uncertain && !done && <Link href={`${BASE}/${order.id}`} className="admin-button admin-button--secondary">Cancel</Link>}</div>
    {protectedOk && can.read_attachment && viewing && <PrescriptionViewer file={viewing} load={attachmentBlob} download={downloadAttachment} allowed={can.read_attachment} documentLabel="Attachment" returnFocusRef={viewerOpener} onClose={() => setViewing(null)} />}
    {leaveDialog}
  </div></AdminLayout>;
}
