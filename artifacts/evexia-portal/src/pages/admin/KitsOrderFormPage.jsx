import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'wouter';
import { ArrowLeft, Eye, Paperclip, X } from 'lucide-react';
import AdminLayout, { useOrderBase, useOrderPortal, useOrderActions } from '../../components/orders/OrderPortalContext.jsx';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import InfoDisclosure from '../../components/admin/InfoDisclosure.jsx';
import KitsReferenceSelect from '../../components/admin/KitsReferenceSelect.jsx';
import MasterFilePicker from '../../components/admin/MasterFilePicker.jsx';
import { DownloadOrderFile, OrderFileList, OrderFileRow } from '../../components/orders/OrderFiles.jsx';
import { KIT_PRODUCTS, STATUSES, blankOrder, fileSize, productSummary, validateAttachments, request, orderInput, uploadAttachment, downloadAttachment, attachmentBlob, paymentStatusLabel } from '../../services/serverKits.js';
import PrescriptionViewer from '../../components/immunotherapy/PrescriptionViewer.jsx';
import KitsOrderEditor from './KitsOrderEditor.jsx';
import KitsPricingSummary from '../../components/orders/KitsPricingSummary.jsx';
import '../../kitsOrders.css';
import { kitsBusinessErrors } from '../../services/serverKits.js';
import '../../orderEntry.css';
import EffectiveDoctorDays from '../../components/orders/EffectiveDoctorDays.jsx';
import { DraftEntry, usePersistentOrderDraft } from '../../components/orders/PersistentOrderDraft.jsx';
import useOrderDraftNavigation from '../../components/orders/useOrderDraftNavigation.jsx';
import FreeKitAction from '../../components/orders/FreeKitAction.jsx';
import KitsParkingEditor from '../../components/orders/KitsParkingEditor.jsx';
import OrderApproval from '../../components/orders/OrderApproval.jsx';
import MRSettlementSummary from '../../components/orders/MRSettlementSummary.jsx';
import useKitsDoctorMRSelection from '../../hooks/useKitsDoctorMRSelection.js';

const LABELS = { orderFor: 'Order for', doctorId: 'Doctor', mrId: 'MR', products: 'Products', 'kit-product': 'Kit product', 'kit-custom': 'Custom value', 'kit-volume': 'Kit volume', 'kit-quantity': 'Kit quantity', lancets: 'Lancets', applicators: 'Applicators', tray: 'Tray', shipping: 'Shipping', 'other-name': 'Recipient name', 'other-phone': 'Recipient phone', 'other-line1': 'Address line 1', 'other-country': 'Country', 'other-state': 'State', 'other-city': 'City', 'other-pincode': 'Pincode', attachments: 'Attachments' };
const Err = ({ id, text }) => (text ? <p className="kits-error" id={id} role="alert">{text}</p> : null);

const SHIPPING_LABELS = { doctor: 'Doctor', mr: 'MR', other: 'Other' };

function ContactSummary({ person, empty, testId }) {
  if (!person) return <p className="kits-unavailable" data-testid={testId}>{empty}</p>;
  const a = person.address || {};
  const street = [a.line1, a.line2].filter(Boolean).join(', ');
  const locality = [a.city, a.state, a.pincode].filter(Boolean).join(', ');
  const lines = [street, a.landmark ? `Landmark: ${a.landmark}` : '', locality, a.country].filter(Boolean);
  return <div className="kits-contact" data-testid={testId}>
    <div className="kits-contact__identity">
      <p className="kits-contact__name">{person.name || '-'}</p>
      {person.phone && <p className="kits-contact__phone">{person.phone}</p>}
    </div>
    {lines.length > 0
      ? <address className="kits-contact__address">{lines.map((line, i) => <span key={i}>{line}</span>)}</address>
      : <p className="kits-unavailable">No address recorded.</p>}
  </div>;
}

function Facts({ person, empty, testId }) {
  if (!person) return <p className="kits-unavailable" data-testid={testId}>{empty}</p>;
  const a = person.address || {};
  const rows = [['Name', person.name], ['Phone no.', person.phone], ['Address line 1', a.line1], ['Address line 2', a.line2], ['Landmark', a.landmark], ['Country', a.country], ['State', a.state], ['City', a.city], ['Pincode', a.pincode]];
  return <dl className="kits-facts" data-testid={testId}>{rows.map(([k, x]) => <div key={k}><dt>{k}</dt><dd>{x || '-'}</dd></div>)}</dl>;
}

export default function KitsOrderFormPage({ id, mode = 'view' }) {
  const BASE = useOrderBase('kits-consumables');
  const can = useOrderActions('kits');
  const [order, setOrder] = useState(null), [error, setError] = useState(''), [loading, setLoading] = useState(Boolean(id)), [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!id || (mode === 'edit' && !can.edit)) return undefined;
    const controller = new AbortController();
    setLoading(true); setError(''); setOrder(null);
    request(`/${id}`, { signal: controller.signal }).then(setOrder).catch((e) => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, revision, mode, can.edit]);
  if (mode === 'edit' && !can.edit) return <AdminLayout title="Kits & Consumables"><div className="kits"><section className="admin-panel kits-panel"><h1>Edit Access Denied</h1><p role="alert">You do not have access to edit this order.</p><Link href={BASE}>Back to orders</Link></section></div></AdminLayout>;
  if (id) {
    if (!order) return <AdminLayout title="Kits & Consumables" breadcrumb={{ loading: !error }}><div className="kits"><div className="admin-panel kits-panel kits-empty" data-testid="kits-missing">
      <h1>{loading ? 'Loading Saved Order…' : 'Order Not Available'}</h1>{error && <p role="alert">{error}</p>}
      {!loading && <button type="button" className="admin-button" onClick={() => setRevision((n) => n + 1)}>Retry</button>}
      <Link href={BASE} className="admin-button">Back to orders</Link></div></div></AdminLayout>;
    if (mode === 'edit' && order.freeKit) return <AdminLayout title="Kits & Consumables" breadcrumb={{ label: order.number }}><div className="kits"><h1>Free Kit</h1><p>Editing and pricing are permanently locked.</p><Link href={`${BASE}/${order.id}`}>View saved order</Link></div></AdminLayout>;
    return mode === 'edit' ? <KitsOrderEditor order={order} /> : <Summary order={order} />;
  }
  return <DraftEntry kind="kits">{(draft) => <Form draft={draft} />}</DraftEntry>;
}

function Summary({ order: initialOrder }) {
  const [order, setOrder] = useState(initialOrder);
  const can = useOrderActions('kits');
  const { portal } = useOrderPortal();
  const canPreview = (portal === 'mr' || can.protected) && can.read_attachment;
  const [viewing, setViewing] = useState(null);
  const viewerOpener = useRef(null);
  const headingRef = useRef(null);
  const BASE = useOrderBase('kits-consumables');
  const { date } = useAdminDateFormatters();
  const doctor = order.doctor, mr = order.mr;
  const k = order.kit || {};
  const kitOn = k.product || k.custom || k.volume || k.quantity;
  const rec = order.recipient;
  const showPricing = Boolean(can.protected || can.edit || can.decide);
  const hasPricedItemsTable = Boolean(showPricing && order.pricing && order.freeKit?.classification !== 'Free kit');
  const canEditOrder = !order.freeKit && (portal === 'mr' ? Boolean(can.edit && order.mrEditable) : Boolean(showPricing && can.canEditRecord(order)));
  const shippingLabel = SHIPPING_LABELS[order.shipping] || order.shipping;
  return <AdminLayout title="Kits & Consumables" breadcrumb={{ label: order.number }}><div className="kits kits-saved">
    <div className="admin-page-head kits-saved__head">
      <div>
        <h1 ref={headingRef} tabIndex={-1}>Order {order.number}</h1>
        <div className="kits-saved__meta">
          <span className="kits-saved__meta-date">Ordered {date(order.date)}</span>
          <span className="kits-pill kits-pill--status" data-testid="kits-summary-status">{order.status}</span>
          {portal !== 'mr' && <span className="kits-pill kits-pill--payment">Payment: {paymentStatusLabel(order)}</span>}
        </div>
      </div>
      <div className="kits-actions-top">
        {portal !== 'mr' && <OrderApproval kind="kits" order={order} request={request} presentation="header-actions" onApproved={setOrder} returnFocusRef={headingRef} />}
        {canEditOrder && <Link href={`${BASE}/${order.id}/edit`} className="admin-button">{portal === 'mr' ? 'Edit order' : 'Edit order and pricing'}</Link>}
        <FreeKitAction order={order} onSaved={setOrder} showLockedNotice={false} returnFocusRef={headingRef} />
        <Link href={BASE} className="admin-button admin-button--secondary" data-testid="kits-back"><ArrowLeft size={15} aria-hidden="true" />Back</Link>
      </div>
    </div>
    <div className="kits-layout">
      <div className="kits-main">
        <section className="admin-panel kits-panel" aria-labelledby="kits-s-items">
          <h2 id="kits-s-items">Order details</h2>
          <dl className="kits-saved__meta-grid">
            <div><dt>Order for</dt><dd>{order.orderFor === 'mr' ? `MR: ${mr?.name || '-'}` : `Doctor: ${doctor?.name || '-'}`}</dd></div>
            <div><dt>Order date</dt><dd>{date(order.date)}</dd></div>
            <div><dt>Doctor</dt><dd>{doctor?.name || '-'}</dd></div>
            <div><dt>MR</dt><dd>{mr?.name || 'Not selected'}</dd></div>
            <div><dt>Patient</dt><dd>{order.patient?.name || 'Not selected'}</dd></div>
            {portal !== 'mr' && <div><dt>Payment status (Accounts ledger)</dt><dd>{paymentStatusLabel(order)}</dd></div>}
          </dl>
          {order.freeKit && !showPricing && <p role="status" className="kits-saved__free-notice"><strong>Free kit</strong> · No charge, invoice or financial contribution. Editing and pricing are permanently locked.</p>}
          {!hasPricedItemsTable && <div className="kits-saved__subsection">
            <h3>Ordered items</h3>
            <dl className="kits-facts" data-testid="kits-summary-items">
              <div><dt>Summary</dt><dd>{productSummary(order)}</dd></div>
              {kitOn && <>
                <div><dt>Kit product</dt><dd>{k.product === 'Customized' ? `Customized (${k.custom})` : k.product || '-'}</dd></div>
                <div><dt>Kit volume (ml)</dt><dd>{k.volume || '-'}</dd></div>
                <div><dt>Kit quantity</dt><dd>{k.quantity || '-'}</dd></div>
              </>}
              {order.lancets && <div><dt>Lancets</dt><dd>{order.lancets}</dd></div>}
              {order.applicators && <div><dt>Applicators</dt><dd>{order.applicators}</dd></div>}
              {order.tray && <div><dt>Tray</dt><dd>{order.tray}</dd></div>}
            </dl>
          </div>}
        </section>
        {portal === 'mr' && <MRSettlementSummary kind="Kit" orderId={order.id} />}
        {showPricing && <section className="admin-panel kits-panel" aria-labelledby="kits-s-pricing">
          <h2 id="kits-s-pricing">Order items and pricing</h2>
          <KitsPricingSummary order={order} showContribution={portal !== 'admin'} />
        </section>}
        {portal === 'admin' && <KitsParkingEditor order={order} onSaved={setOrder} />}
      </div>
      <div className="kits-side">
        <section className="admin-panel kits-panel" aria-labelledby="kits-s-shipping"><h2 id="kits-s-shipping">Shipping ({shippingLabel})</h2><ContactSummary person={rec} empty="Recipient unavailable." testId="kits-summary-shipping" /></section>
        <section className="admin-panel kits-panel kits-saved__billing" aria-labelledby="kits-s-billing"><h2 id="kits-s-billing">Billing doctor</h2><ContactSummary person={order.billing || doctor} empty="Billing doctor unavailable." testId="kits-summary-billing" /></section>
        {order.patient && <section className="admin-panel kits-panel" aria-labelledby="kits-s-patient"><h2 id="kits-s-patient">Patient (historical)</h2><ContactSummary person={order.patient} empty="Not selected." /></section>}
        <section className="admin-panel kits-panel" aria-labelledby="kits-s-remarks">
          <h2 id="kits-s-remarks">Remarks</h2>
          {order.remarks?.trim()
            ? <p className="kits-saved__remarks">{order.remarks}</p>
            : <p className="kits-unavailable">No remarks added.</p>}
        </section>
        <section className="admin-panel kits-panel" aria-labelledby="kits-s-attachments">
          <h2 id="kits-s-attachments">Private attachments</h2>
          <OrderFileList empty="No attachments saved.">{(order.attachments || []).map((f) => <DownloadOrderFile key={f.id} file={f} allowed={can.read_attachment} download={downloadAttachment} status="Saved attachment"
            actions={canPreview && !f.restricted && f.state === 'verified'
              ? <button type="button" className="admin-button admin-button--secondary" onClick={(event) => { viewerOpener.current = event.currentTarget; setViewing(f); }} aria-label={`View ${f.name}`}><Eye size={15} aria-hidden="true" />View</button>
              : null} />)}</OrderFileList>
        </section>
      </div>
    </div>
    {canPreview && viewing && <PrescriptionViewer file={viewing} load={attachmentBlob} download={downloadAttachment} allowed={can.read_attachment} documentLabel="Attachment" returnFocusRef={viewerOpener} onClose={() => setViewing(null)} />}
    </div></AdminLayout>;
}

// Placement-only: never apply this default to shared blank orders or saved edits.
function placementValues(values, mrPortal) {
  return mrPortal ? { ...values, kit: { ...values.kit, volume: '1' } } : values;
}

function Form({ draft }) {
  const persistent = usePersistentOrderDraft('kits', draft);
  const can = useOrderActions('kits');
  const BASE = useOrderBase('kits-consumables');
  const { portal, mr: authenticatedMR } = useOrderPortal();
  const mrPortal = portal === 'mr';
  const [, navigate] = useLocation();
  const [v, setV] = useState(() => placementValues(draft?.payload.values || ({ ...blankOrder(), mrId: authenticatedMR?.id || '' }), mrPortal));
  const [errors, setErrors] = useState({});
  const [fileMsg, setFileMsg] = useState('');
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [doctor, setDoctor] = useState(null), [mr, setMr] = useState(authenticatedMR);
  const [policy, setPolicy] = useState(null), [policyError, setPolicyError] = useState('');
  const submission = useRef(null), saving = useRef(false), uploads = useRef(new Map());
  const initial = useRef(JSON.stringify(v)), done = useRef(false);
  const summaryRef = useRef(null);
  const set = (p) => setV((c) => ({ ...c, ...p }));
  const assignment = useKitsDoctorMRSelection({ values: v, patch: set, doctor, setDoctor, setMR: setMr, requester: request });
  const leaveDialog = useOrderDraftNavigation({
    dirty: !done.current && JSON.stringify(v) !== initial.current,
    pending: busy || assignment.pending || uncertain || persistent.locked,
    onBlocked: () => setErrors({ save: 'Confirm the pending save before leaving this editor.' }),
  });
  useEffect(() => {
    if (!can.upload_attachment) return undefined;
    const controller = new AbortController();
    request('/policy', { signal: controller.signal }).then(setPolicy).catch((e) => { if (!controller.signal.aborted) setPolicyError(e.message); });
    return () => controller.abort();
  }, [can.upload_attachment]);
  const setKit = (p) => setV((c) => placementValues({ ...c, kit: { ...c.kit, ...p } }, mrPortal));
  const setOther = (p) => setV((c) => ({ ...c, other: { ...c.other, ...p } }));
  const setOtherAddr = (p) => setV((c) => ({ ...c, other: { ...c.other, address: { ...c.other.address, ...p } } }));
  const focusId = (k) => requestAnimationFrame(() => { const el = document.getElementById(`kits-${k}`); if (el) { el.scrollIntoView?.({ block: 'center' }); el.focus(); } });
  const recipient = v.shipping === 'doctor' ? doctor : v.shipping === 'mr' ? mr : v.other;
  const e = errors;
  const inv = (k) => ({ id: `kits-${k}`, 'aria-invalid': Boolean(e[k]), 'aria-describedby': e[k] ? `kits-${k}-err` : undefined, 'data-testid': `kits-input-${k}` });

  function addFiles(list) {
    const files = [...list];
    const msg = validateAttachments(files, v.attachments);
    const sizeError = policy && files.some((f) => f.size > policy.maxBytes) ? `Each file must be at most ${fileSize(policy.maxBytes)}.` : '';
    setFileMsg(msg || sizeError);
    if (!msg && !sizeError) set({ attachments: [...v.attachments, ...files] });
  }
  async function save(asDraft = false) {
    if (saving.current || assignment.pending || !can.add || (asDraft && uncertain) || (!asDraft && persistent.locked)) return;
    if (!submission.current) {
      const invalid = kitsBusinessErrors(placementValues(v, mrPortal));
      if (Object.keys(invalid).length) { setErrors(invalid); focusId(Object.keys(invalid)[0]); return; }
    }
    if (fileMsg) {
      setErrors({ attachments: 'The rejected files were not attached. Choose valid files, or continue explicitly without them.' });
      requestAnimationFrame(() => summaryRef.current?.focus());
      return;
    }
    saving.current = true; setBusy(true); setErrors({});
    try {
      if (asDraft) {
        const attachments = [];
        for (const file of v.attachments) {
          if (file.id) { attachments.push(file); continue; }
          if (!uploads.current.has(file)) uploads.current.set(file, await uploadAttachment(file));
          attachments.push(uploads.current.get(file));
        }
        const saved = await persistent.persist({ values: placementValues({ ...v, attachments }, mrPortal) });
        const values = placementValues(saved.payload.values, mrPortal);
        setV(values); initial.current = JSON.stringify(values);
        return;
      }
      if (!submission.current) {
        const attachments = [];
        for (const file of v.attachments) {
          if (file.id) { attachments.push(file); continue; }
          if (!uploads.current.has(file)) uploads.current.set(file, await uploadAttachment(file));
          attachments.push(uploads.current.get(file));
        }
        const input = orderInput(placementValues({ ...v, attachments }, mrPortal));
        // The displayed default alone must not request a kit in consumables-only orders.
        if (mrPortal && !input.kit.product && !input.kit.custom && !input.kit.quantity) input.kit.volume = '';
        submission.current = { ...input, idempotencyKey: crypto.randomUUID() };
      }
      const order = await persistent.submit(submission.current, () => request('', { body: submission.current }));
      submission.current = null; saving.current = false; setUncertain(false);
      done.current = true; navigate(`${BASE}/${order.id}`);
    } catch (error) {
      const keep = !asDraft && (uncertain || Boolean(error.ambiguous));
      setUncertain(keep);
      if (!keep) submission.current = null;
      setErrors({ [error.stage || 'save']: error.message || (asDraft
        ? 'Draft save was not confirmed. Your entries are preserved; retry the unchanged draft save.'
        : 'Order submission was not confirmed. Your entries are preserved; retry the unchanged submission.') });
      requestAnimationFrame(() => summaryRef.current?.focus());
    } finally { saving.current = false; setBusy(false); }
  }
  const errList = Object.entries(errors);
  const otherField = (k, label, addr, optional) => {
    const key = `other-${k}`;
    return <div className="kits-field"><label htmlFor={`kits-${key}`}>{label}{optional ? ' (optional)' : ''}</label>
      <input {...inv(key)} value={addr ? v.other.address[k] : v.other[k]} onChange={(ev) => (addr ? setOtherAddr({ [k]: ev.target.value }) : setOther({ [k]: ev.target.value }))} />
      <Err id={`kits-${key}-err`} text={e[key]} /></div>;
  };
  const consumable = (k, label) => <div className="kits-field"><label htmlFor={`kits-${k}`}>{label} - products</label>
    <input {...inv(k)} inputMode="numeric" value={v[k]} onChange={(ev) => set({ [k]: ev.target.value })} placeholder="Count, optional" /><Err id={`kits-${k}-err`} text={e[k]} /></div>;
  const doctorSelect = (labelActions) => <KitsReferenceSelect showClearAction={false} disabled={busy || uncertain} id="kits-doctorId" kind="doctors" label="Doctor (billing)" labelActions={labelActions} value={v.doctorId}
    onChange={(x, person) => mrPortal
      ? (set({ doctorId: x, patientId: '', mrId: authenticatedMR?.id || '' }), setMr(authenticatedMR))
      : assignment.selectDoctor(x, person)}
    onPerson={setDoctor} />;

  return <AdminLayout title="Kits & Consumables"><div className="kits order-entry kits-entry">
    <div className="admin-page-head"><div><h1>Add Order</h1></div>
      <div className="kits-actions-top">
        <button type="button" className="admin-button admin-button--secondary" disabled={!can.add || busy || assignment.pending || uncertain} onClick={() => save(true)}>{busy ? 'Saving…' : persistent.unknown ? 'Retry unchanged draft save' : 'Save as Draft'}</button>
        <button type="button" className="admin-button" disabled={!can.add || !can.upload_attachment || busy || assignment.pending || !policy || persistent.locked} onClick={() => save(false)} data-testid="kits-save">{busy ? 'Saving…' : uncertain ? 'Retry unchanged save' : 'Submit order'}</button>
        {!busy && !uncertain && <Link href={BASE} className="admin-button admin-button--secondary" data-testid="kits-cancel">Cancel</Link>}
      </div></div>
    {!can.upload_attachment && <p role="status">Upload Attachment permission is required for this form's mandatory attachment. Your draft remains in this tab.</p>}
    {policyError && <p role="alert">{policyError} <button type="button" className="kits-link" onClick={() => { setPolicyError(''); request('/policy').then(setPolicy).catch((e) => setPolicyError(e.message)); }}>Retry upload policy</button></p>}
    {errList.length > 0 && <div className="kits-errors" role="alert" tabIndex={-1} ref={summaryRef} data-testid="kits-error-summary"><strong>{e.upload ? 'Attachment upload needs attention' : e.save ? 'Order save needs attention' : e.validation ? 'Order validation needs attention' : `Fix ${errList.length} problem${errList.length > 1 ? 's' : ''} before saving`}</strong>
      <ul>{errList.map(([k, m]) => <li key={k}>{['upload', 'save', 'validation'].includes(k) ? <span data-testid={`kits-error-${k}`}>{m}</span> : <button type="button" className="kits-link" onClick={() => focusId(k === 'orderFor' ? `orderFor-${v.orderFor}` : k === 'shipping' ? `shipping-${v.shipping}` : k === 'products' ? 'kit-product' : k)} data-testid={`kits-error-${k}`}>{LABELS[k] || k}: {m}</button>}</li>)}</ul></div>}
    {persistent.notice}
    {persistent.saved && JSON.stringify(v) !== JSON.stringify(persistent.saved.payload.values) && <p role="status">Unsaved changes. Save as Draft to keep them.</p>}
    <fieldset className="kits-layout kits-form-fields" disabled={!can.add || busy || uncertain || persistent.locked}>
      <div className="kits-main">
        <section className="admin-panel kits-panel" aria-labelledby="kits-h-order"><h2 id="kits-h-order">Order details</h2>
          <fieldset className="kits-radios" aria-describedby={e.orderFor ? 'kits-orderFor-err' : undefined}><legend>Order for</legend>
            {['doctor', 'mr'].map((o) => <label key={o}><input id={`kits-orderFor-${o}`} type="radio" name="orderFor" checked={v.orderFor === o} onChange={() => set({ orderFor: o })} data-testid={`kits-orderfor-${o}`} />{o === 'doctor' ? 'Doctor' : 'MR'}</label>)}</fieldset>
          <Err id="kits-orderFor-err" text={e.orderFor} />
          <Err id="kits-products-err" text={e.products} />
          <div className="kits-row"><strong>Stallergo Skin Prick Kit</strong>
            <div className="kits-grid">
              <div className="kits-field"><label htmlFor="kits-kit-product">Products</label>
                <select {...inv('kit-product')} value={v.kit.product} onChange={(ev) => setKit({ product: ev.target.value })}><option value="">Select</option>{KIT_PRODUCTS.map((p) => <option key={p}>{p}</option>)}</select><Err id="kits-kit-product-err" text={e['kit-product']} /></div>
              {v.kit.product === 'Customized' && <div className="kits-field"><label htmlFor="kits-kit-custom">Custom value</label><input {...inv('kit-custom')} value={v.kit.custom} onChange={(ev) => setKit({ custom: ev.target.value })} /><Err id="kits-kit-custom-err" text={e['kit-custom']} /></div>}
              <div className="kits-field"><label htmlFor="kits-kit-volume">Volume (ml)</label><input {...inv('kit-volume')} inputMode="decimal" readOnly={mrPortal} value={v.kit.volume} onChange={(ev) => setKit({ volume: ev.target.value })} /><Err id="kits-kit-volume-err" text={e['kit-volume']} /></div>
              <div className="kits-field"><label htmlFor="kits-kit-quantity">Quantity</label><input {...inv('kit-quantity')} inputMode="numeric" value={v.kit.quantity} onChange={(ev) => setKit({ quantity: ev.target.value })} /><Err id="kits-kit-quantity-err" text={e['kit-quantity']} /></div>
            </div><p className="kits-hint">Product, volume and quantity are configuration values, not prices.</p></div>
          <div className="kits-row"><div className="kits-grid">{consumable('lancets', 'Lancets')}{consumable('applicators', 'Applicators')}{consumable('tray', 'Tray')}</div></div>
        </section>
        <section className="admin-panel kits-panel" aria-labelledby="kits-h-more"><h2 id="kits-h-more">Remarks and attachments</h2>
          <div className="kits-field"><label htmlFor="kits-remarks">Remarks</label><textarea {...inv('remarks')} rows={3} value={v.remarks} onChange={(ev) => set({ remarks: ev.target.value })} data-testid="kits-input-remarks" /><Err id="kits-remarks-err" text={e.remarks} /></div>
          <div className="kits-field" style={{ marginTop: 14 }}><span>Attachments (optional)</span>
            <MasterFilePicker id="kits-attachments" icon={Paperclip} disabled={!can.upload_attachment} multiple accept="application/pdf,image/jpeg,image/png,image/webp,.pdf,.jpg,.jpeg,.png,.webp" aria-label="Kits attachments (optional)" aria-invalid={Boolean(fileMsg || e.attachments)} aria-describedby="kits-files-hint kits-attachments-err" onChange={(ev) => { addFiles(ev.target.files); ev.target.value = ''; }} data-testid="kits-input-files">{v.attachments.length ? `${v.attachments.length} files selected — choose more` : 'Choose PDF or image files'}</MasterFilePicker>
            <p className="kits-hint" id="kits-files-hint">Up to 10 PDF, JPEG, PNG or WebP files, {policy ? fileSize(policy.maxBytes) : '10 MB'} each.</p>
            <Err id="kits-attachments-err" text={fileMsg || e.attachments} />
            {fileMsg && <button type="button" className="kits-link kits-file-dismiss" onClick={() => { setFileMsg(''); setErrors((current) => ({ ...current, attachments: undefined })); }}>Continue without rejected files</button>}</div>
          <OrderFileList label="Selected attachments" empty="No files selected." data-testid="kits-file-list">{v.attachments.map((f, i) => <OrderFileRow key={`${f.name}-${i}`} name={f.name} size={f.size}
            status={f.id ? 'Verified upload retained in saved draft' : 'Selected locally — uploads and verification occur when saving.'}
            actions={<button type="button" className="admin-icon-button" aria-label={`Remove ${f.name}`} onClick={() => set({ attachments: v.attachments.filter((_, j) => j !== i) })} data-testid={`kits-remove-file-${i}`}><X size={16} aria-hidden="true" /></button>} />)}</OrderFileList>
        </section>
      </div>
      <div className="kits-side">
        <section className="admin-panel kits-panel" aria-labelledby="kits-h-people">
          <InfoDisclosure id="kits-doctor-details-help" title="Doctor details" text="Patient is optional for supply orders. If selected, the Patient must belong to the billing Doctor. A selected MR must match that Doctor’s current assignment. No masters or clinical history are created." testId="button-kits-doctor-details-info">
            <h2 id="kits-h-people">Doctor details</h2>
          </InfoDisclosure>
          <div className="kits-grid">
            <div className="kits-entry__doctor-field">
              {portal === 'mr' ? <EffectiveDoctorDays doctorId={v.doctorId} request={request}>
                {({ controls, feedback }) => <>{doctorSelect(controls)}{feedback}</>}
              </EffectiveDoctorDays> : doctorSelect()}
            </div>
            {portal === 'mr' ? <div className="kits-field"><label htmlFor="kits-mrId">MR (signed-in account)</label><input id="kits-mrId" readOnly value={authenticatedMR.name} /></div>
              : <KitsReferenceSelect showClearAction={false} disabled={busy || uncertain} id="kits-mrId" kind="mrs" label={`MR${v.orderFor === 'mr' || v.shipping === 'mr' ? '' : ' (optional)'}`} value={v.mrId} onChange={assignment.selectMR} onPerson={setMr} />}
            <KitsReferenceSelect showClearAction={false} disabled={busy || uncertain} id="kits-patientId" kind="patients" label="Patient (optional)" value={v.patientId} onChange={(x) => set({ patientId: x })} />
          </div>
          {portal !== 'mr' && assignment.message && <p className="kits-hint" role="status">{assignment.message}</p>}
          {portal !== 'mr' && assignment.pending && <p className="kits-hint" role="status">Checking the current Doctor–MR assignment…</p>}
        </section>
        <section className="admin-panel kits-panel" aria-labelledby="kits-h-ship"><h2 id="kits-h-ship">Shipping details</h2>
          <fieldset className="kits-radios" aria-describedby={e.shipping ? 'kits-shipping-err' : undefined}><legend>Ship to</legend>
            {[['doctor', 'Doctor'], ['mr', 'MR'], ['other', 'Other']].map(([s, l]) => <label key={s}><input id={`kits-shipping-${s}`} type="radio" name="shipping" checked={v.shipping === s} onChange={() => set({ shipping: s })} data-testid={`kits-ship-${s}`} />{l}</label>)}</fieldset>
          <Err id="kits-shipping-err" text={e.shipping} />
          {(v.shipping === 'other' || Object.keys(e).some((key) => key.startsWith('other-'))) ? <div className="kits-grid" data-testid="kits-other-form">
            {otherField('name', 'Name')}{otherField('phone', 'Phone no.')}{otherField('line1', 'Address line 1', true)}{otherField('line2', 'Address line 2', true, true)}{otherField('landmark', 'Landmark', true, true)}{otherField('country', 'Country', true)}{otherField('state', 'State', true)}{otherField('city', 'City', true)}{otherField('pincode', 'Pincode', true)}</div>
            : <Facts person={recipient} empty={`Choose a ${v.shipping === 'mr' ? 'MR' : 'doctor'} to see the shipping address. Address unavailable.`} testId="kits-shipping-facts" />}
        </section>
        <section className="admin-panel kits-panel" aria-labelledby="kits-h-bill"><h2 id="kits-h-bill">Billing details</h2>
          <p className="kits-hint">Always the selected doctor, independent of shipping.</p>
          <Facts person={doctor} empty="Choose a doctor to see billing details." testId="kits-billing-facts" />
        </section>
      </div>
    </fieldset>
    {leaveDialog}
    </div></AdminLayout>;
}

export { STATUSES };
