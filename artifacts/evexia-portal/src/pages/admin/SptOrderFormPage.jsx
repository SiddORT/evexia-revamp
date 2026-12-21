import { useEffect, useRef, useState } from 'react';
import { businessTextError } from '../../services/masterValidation.js';
import { Link } from 'wouter';
import { ArrowLeft, Trash2, UserPlus } from 'lucide-react';
import AdminLayout, { useOrderBase, useOrderPortal, useOrderActions } from '../../components/orders/OrderPortalContext.jsx';
import DataTable from '../../components/admin/DataTable.jsx';
import SptReferenceSelect from '../../components/admin/SptReferenceSelect.jsx';
import { request, GENDERS, money, totalMinor, validateOrder, orderInput } from '../../services/serverSpt.js';
import useOrderDraftNavigation from '../../components/orders/useOrderDraftNavigation.jsx';
import '../../sptOrders.css';
import '../../orderEntry.css';
import OrderApproval from '../../components/orders/OrderApproval.jsx';
import EffectiveDoctorDays from '../../components/orders/EffectiveDoctorDays.jsx';
import MRSettlementSummary from '../../components/orders/MRSettlementSummary.jsx';

function Shell({ children, entry = false, breadcrumb }) {
  return <AdminLayout title="SPT" breadcrumb={breadcrumb}><div className={`spt spt-form${entry ? ' order-entry spt-entry' : ''}`}>{children}</div></AdminLayout>;
}

function formatGender(gender) {
  if (!gender || typeof gender !== 'string') return '—';
  const trimmed = gender.trim();
  if (!trimmed) return '—';
  const matched = GENDERS.find((g) => g.toLowerCase() === trimmed.toLowerCase());
  if (matched) return matched;
  return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
}

function sourceLabel(source) {
  return source === 'spt' ? 'SPT' : 'Patient Master';
}

function OrderForm({ order, mode }) {
  const can = useOrderActions('spt');
  const BASE = useOrderBase('spt');
  const { portal, mr } = useOrderPortal();
  const mrPortal = portal === 'mr';
  const [record, setRecord] = useState(order);
  const [decisionRecord, setDecisionRecord] = useState(order);
  const [reviewBusy, setReviewBusy] = useState(false);
  const editableRecord = record && (mrPortal ? record.mrEditable : can.canEditRecord(record));
  const readOnly = record ? mode !== 'edit' || !editableRecord || !can.edit : !can.add;
  const [doctorId, setDoctorId] = useState(order?.doctorId || '');
  const [mrId, setMrId] = useState(order?.mrId || mr?.id || '');
  const [patients, setPatients] = useState(() => order ? order.patients.map((p) => ({ ...p })) : []);
  const [remarks, setRemarks] = useState(order?.remarks || '');
  const [errors, setErrors] = useState({});
  const [pending, setPending] = useState('');
  const [registering, setRegistering] = useState(false);
  const [reg, setReg] = useState({ name: '', gender: '', age: '' });
  const [regErrors, setRegErrors] = useState({});
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [success, setSuccess] = useState('');
  const submission = useRef(null), sending = useRef(false);
  const outcomeUnknown = useRef(false);
  const registerBtn = useRef(null);
  const regName = useRef(null);
  const summaryRef = useRef(null);
  const headingRef = useRef(null);

  const [preview, setPreview] = useState(null);
  const [registered, setRegistered] = useState([]);
  const total = totalMinor(patients);
  const values = { doctorId, mrId, patients, remarks };
  const initialDraft = useRef(JSON.stringify(values));
  const leaveDialog = useOrderDraftNavigation({
    dirty: !readOnly && initialDraft.current !== JSON.stringify(values),
    pending: busy || uncertain || reviewBusy,
    onBlocked: () => setErrors({ form: 'Submission outcome is not yet confirmed. Keep this page open and retry the unchanged submission.' }),
  });

  function add() {
    if (!preview || patients.some((p) => p.id === preview.id) || patients.length >= 200) return;
    setPatients((list) => [...list, { ...preview, amount: '' }]);
    setPending(''); setPreview(null);
    setErrors((e) => ({ ...e, patients: undefined }));
  }
  const remove = (pid) => {
    setPatients((list) => list.filter((p) => p.id !== pid));
    setErrors((e) => ({ ...e, [`amount-${pid}`]: undefined }));
  };
  const setAmount = (pid, amount) => {
    setPatients((list) => list.map((p) => p.id === pid ? { ...p, amount } : p));
    setErrors((e) => ({ ...e, [`amount-${pid}`]: undefined }));
  };

  function openRegister() { setRegistering(true); setRegErrors({}); setTimeout(() => regName.current?.focus(), 0); }
  function closeRegister() { setRegistering(false); setReg({ name: '', gender: '', age: '' }); setRegErrors({}); setTimeout(() => registerBtn.current?.focus(), 0); }
  async function sendPending() {
    if (sending.current || !submission.current) return;
    sending.current = true; setBusy(true); setSuccess(''); setErrors({});
    const current = submission.current;
    try {
      const result = await request(current.path, { body: current.body });
      submission.current = null; outcomeUnknown.current = false; setUncertain(false);
      if (current.kind === 'registration') {
        setRegistered((list) => [result, ...list]);
        setPending(result.id); setPreview(result); closeRegister();
        setSuccess(`${result.code} registered for SPT. Select Add patient to include this patient in the order. No Patient Master or login account was created.`);
      } else {
        initialDraft.current = JSON.stringify({ doctorId: result.doctorId || '', mrId: result.mrId || '', patients: result.patients, remarks: result.remarks });
        setRecord(result); setDecisionRecord(result); setPatients(result.patients);
        setSuccess(`${result.number} ${result.status === 'Draft' ? 'saved as Draft' : 'saved'}. ${result.total == null ? 'Pending pricing — not approved.' : `Total INR ${result.total}.`}`);
      }
    } catch (error) {
      // A pre-send/session failure on a retry cannot prove what happened to
      // the earlier uncertain write. Retain its key until a confirmed response.
      outcomeUnknown.current = outcomeUnknown.current || Boolean(error.ambiguous);
      setUncertain(outcomeUnknown.current);
      if (!outcomeUnknown.current) submission.current = null;
      setErrors({ form: `${error.message}${outcomeUnknown.current ? ' Do not enter a new submission. Retry the unchanged submission below.' : ''}` });
      setTimeout(() => summaryRef.current?.focus(), 0);
    } finally { sending.current = false; setBusy(false); }
  }
  function submitRegister(event) {
    event.preventDefault();
    if (sending.current || submission.current) return;
    const errs = {};
    if (!reg.name.trim() || reg.name.trim().length > 100) errs.name = 'Enter a name of 1–100 characters.';
    else if (businessTextError(reg.name)) errs.name = businessTextError(reg.name);
    if (!GENDERS.includes(reg.gender)) errs.gender = 'Choose a gender.';
    if (!/^\d{1,3}$/.test(reg.age) || Number(reg.age) > 120) errs.age = 'Enter a whole age from 0 to 120.';
    if (Object.keys(errs).length) {
      setRegErrors(errs);
      document.getElementById(`spt-reg-${Object.keys(errs)[0]}`)?.focus();
      return;
    }
    submission.current = { kind: 'registration', path: '/patients',
      body: { name: reg.name.trim(), gender: reg.gender, age: Number(reg.age), idempotencyKey: crypto.randomUUID() } };
    void sendPending();
  }

  function save(status) {
    if (sending.current || submission.current || readOnly || reviewBusy) return;
    if (record?.status === 'Rejected') status = 'Rejected';
    if (['In process', 'Shipped', 'Delivered'].includes(record?.status)) status = record.status;
    const errs = validateOrder(values, status);
    if (Object.keys(errs).length) {
      setErrors(errs);
      setTimeout(() => (errs.remarks ? document.getElementById('spt-remarks') : summaryRef.current)?.focus(), 0);
      return;
    }
    submission.current = { kind: 'order', path: record?.id ? `/${record.id}/edit` : '',
      body: { ...orderInput(values, status), expected_version: record?.version ?? null, idempotencyKey: crypto.randomUUID() } };
    void sendPending();
  }

  const errorList = Object.entries(errors).filter(([, m]) => m);
  const labelFor = (key) => key === 'form' ? 'Submission' : key === 'remarks' ? 'Remarks' : key === 'doctorId' ? 'Doctor' : key === 'mrId' ? 'MR' : key === 'patients' ? 'Patients'
    : mr ? `Amount for ${patients.find((p) => key === `amount-${p.id}`)?.name || 'selected patient'}` : `Amount for ${key.replace('amount-', '')}`;
  const focusField = (key) => document.getElementById(key === 'doctorId' ? 'spt-doctor' : key === 'mrId' ? 'spt-mr' : key === 'patients' ? 'spt-patient' : `spt-${key}`)?.focus();

  const canEditAmounts = !readOnly && !mrPortal;
  const showAmountColumn = readOnly || !mrPortal || patients.some((p) => p.amount !== '' && p.amount != null);

  const columns = [
    {
      key: 'id',
      label: 'Patient ID',
      render: (p) => (
        <div className="spt-patient-id-cell">
          <span className="spt-patient-code">{p.code}</span>
          <span className={`spt-source-badge spt-source-badge--${p.source === 'spt' ? 'spt' : 'master'}`}>
            {sourceLabel(p.source)}
          </span>
        </div>
      ),
    },
    { key: 'name', label: 'Name', render: (p) => <strong className="spt-patient-name">{p.name}</strong> },
    { key: 'gender', label: 'Gender', render: (p) => formatGender(p.gender) },
    { key: 'age', label: 'Age', align: 'right', render: (p) => <span className="spt-num">{p.age}</span> },
    ...(showAmountColumn ? [{
      key: 'amount',
      label: 'Amount (INR)',
      align: 'right',
      render: (p) => !canEditAmounts ? <span className="spt-num spt-amount-value">{money(totalMinor([p]))}</span> : (
        <div className="spt-amount-cell">
          <input id={`spt-amount-${p.id}`} className="spt-input spt-amount" inputMode="decimal" aria-label={`Amount for ${p.name}`} value={p.amount} onChange={(e) => setAmount(p.id, e.target.value)} aria-invalid={Boolean(errors[`amount-${p.id}`])} aria-describedby={errors[`amount-${p.id}`] ? `spt-err-${p.id}` : undefined} placeholder="0.00" data-testid={`input-spt-amount-${p.id}`} />
          {errors[`amount-${p.id}`] && <p className="spt-error" id={`spt-err-${p.id}`}>{errors[`amount-${p.id}`]}</p>}
        </div>
      ),
    }] : []),
    ...(!readOnly ? [{
      key: 'remove',
      label: 'Remove',
      align: 'center',
      render: (p) => <button type="button" className="admin-icon-button admin-icon-button--danger" aria-label={`Remove ${p.name}`} onClick={() => remove(p.id)} data-testid={`button-spt-remove-${p.id}`}><Trash2 size={16} aria-hidden="true" /></button>,
    }] : []),
  ];

  const doctorMeta = [record?.doctor?.phone, record?.doctor?.email].filter(Boolean).join(' · ');
  const mrMeta = readOnly
    ? [record?.mr?.phone, record?.mr?.email].filter(Boolean).join(' · ')
    : 'Your verified saved MR identity. Assignment cannot be changed.';
  const decisionProps = record ? {
    kind: 'spt',
    order: decisionRecord,
    request,
    editing: !readOnly,
    proposedValues: orderInput(values, record.status),
    dirty: !readOnly && initialDraft.current !== JSON.stringify(values),
    blocked: busy || uncertain,
    onLockChange: setReviewBusy,
    onApproved: (saved) => {
      setDecisionRecord(saved);
      if (readOnly || initialDraft.current === JSON.stringify(values)) setRecord(saved);
    },
  } : null;

  return (
    <Shell entry={!readOnly} breadcrumb={{ label: record?.number }}>
      <div className="admin-page-head">
        <div>
          <h1 ref={headingRef} tabIndex={-1}>{readOnly ? `View ${record.number}` : record ? `Edit ${record.number}` : 'Add Order'}</h1>
          {readOnly && <p className="admin-page-head__description">Saved order details.</p>}
        </div>
        <div className="spt-form-head__actions">
          {readOnly ? <>
            {decisionProps && !mrPortal && <OrderApproval {...decisionProps} presentation="header-actions" returnFocusRef={headingRef} />}
            {record && can.edit && editableRecord && <Link href={`${BASE}/${record.id}/edit`} className="admin-button">{record.status === 'Draft' ? 'Resume draft' : 'Edit order'}</Link>}
            <Link href={BASE} className="admin-button admin-button--secondary" data-testid="link-spt-back"><ArrowLeft size={16} aria-hidden="true" />All orders</Link>
          </> : <>
            {decisionProps && !mrPortal && <OrderApproval {...decisionProps} presentation="header-actions" returnFocusRef={headingRef} />}
            {(!record || record.status === 'Draft') && <button type="button" disabled={busy || uncertain || reviewBusy} className="admin-button admin-button--secondary" onClick={() => save('Draft')} data-testid="button-spt-save-draft">Save as Draft</button>}
            <button type="button" disabled={busy || uncertain || reviewBusy} className="admin-button" onClick={() => save('Saved')} data-testid="button-spt-save">{record?.status === 'Rejected' ? 'Save corrections (keep Rejected)' : !record || record.status === 'Draft' ? 'Submit order' : 'Save changes'}</button>
            {!busy && !uncertain && !reviewBusy && <Link href={BASE} className="admin-button admin-button--secondary" data-testid="link-spt-back">Cancel</Link>}
          </>}
        </div>
      </div>
      {success && <p className="spt-notice" role="status">{success}</p>}
      {mrPortal && readOnly && record && <MRSettlementSummary kind="SPT" orderId={record.id} />}
      {mrPortal && !readOnly && <EffectiveDoctorDays doctorId={doctorId} request={request} compact />}
      {busy && <p role="status">Saving on the server… Keep this page open.</p>}
      {errorList.length > 0 && <div className="spt-summary" role="alert" tabIndex={-1} ref={summaryRef} data-testid="status-spt-errors">
        <strong>Please fix the following before saving:</strong>
        <ul>{errorList.map(([key, msg]) => <li key={key}><button type="button" onClick={() => focusField(key)}>{labelFor(key)}</button>: {msg}</li>)}</ul>
      </div>}
      {uncertain && <button type="button" className="admin-button" disabled={busy} onClick={sendPending}>Retry unchanged submission</button>}
      <fieldset className="spt-editor" disabled={busy || uncertain || reviewBusy}>
      <section className="spt-card" aria-labelledby="spt-h-details">
        <div className="spt-card__head">
          <h2 id="spt-h-details">Order details</h2>
        </div>
        <div className="spt-grid">
          <div className={`spt-field${errors.doctorId ? ' spt-field--error' : ''}`}>
            {readOnly ? (
              <div className="spt-readonly">
                <span className="spt-readonly__label">Doctor</span>
                <p className="spt-readonly__value">{record.doctorName || 'Not selected'}</p>
                {doctorMeta && <p className="spt-readonly__meta">{doctorMeta}</p>}
              </div>
            ) : (
              <SptReferenceSelect disabled={busy || uncertain} id="spt-doctor" kind="doctors" label="Doctor" placeholder="Select doctor" value={doctorId} saved={[record?.doctor]} onChange={(v) => { setDoctorId(v); setErrors((e) => ({ ...e, doctorId: undefined })); }} invalid={Boolean(errors.doctorId)} describedBy={errors.doctorId ? 'spt-err-doctor' : undefined} />
            )}
            {errors.doctorId && <p className="spt-error" id="spt-err-doctor">{errors.doctorId}</p>}
          </div>
          <div className={`spt-field${errors.mrId ? ' spt-field--error' : ''}`}>
            {readOnly || mr ? (
              <div className="spt-readonly">
                <span className="spt-readonly__label">MR</span>
                <p className="spt-readonly__value">{readOnly ? record.mrName || 'Not selected' : mr.name}</p>
                {mrMeta && <p className="spt-readonly__meta">{mrMeta}</p>}
              </div>
            ) : (
              <SptReferenceSelect disabled={busy || uncertain} id="spt-mr" kind="mrs" label="MR" placeholder="Select MR" value={mrId} saved={[record?.mr]} onChange={(v) => { setMrId(v); setErrors((e) => ({ ...e, mrId: undefined })); }} invalid={Boolean(errors.mrId)} describedBy={errors.mrId ? 'spt-err-mr' : undefined} />
            )}
            {errors.mrId && <p className="spt-error" id="spt-err-mr">{errors.mrId}</p>}
          </div>
        </div>
      </section>

      <section className="spt-card" aria-labelledby="spt-h-patients">
        <div className="spt-card__head">
          <div className="spt-card__title">
            <h2 id="spt-h-patients">Patients</h2>
            <span className="spt-count-badge" data-testid="text-spt-patient-count">{patients.length === 1 ? '1 patient' : `${patients.length} patients`}</span>
          </div>
          {!readOnly && !mrPortal && <button type="button" ref={registerBtn} className="admin-button admin-button--secondary spt-register-toggle" onClick={openRegister} aria-expanded={registering} data-testid="button-spt-register"><UserPlus size={16} aria-hidden="true" />Register Patient</button>}
        </div>
        {!readOnly && <>
          <div className={`spt-picker${errors.patients ? ' spt-field--error' : ''}`}>
            <SptReferenceSelect disabled={busy || uncertain} id="spt-patient" kind="patients" label="Find patient" placeholder="Search by patient ID or name" value={pending} saved={registered}
              exclude={patients.map((p) => p.id)} onChange={setPending} onPerson={setPreview}
              invalid={Boolean(errors.patients)} describedBy={errors.patients ? 'spt-err-patients' : undefined} />
            <div className="spt-picker__actions">
              <button type="button" className="admin-button" onClick={add} disabled={!preview || patients.length >= 200} data-testid="button-spt-add-patient">Add patient</button>
            </div>
          </div>
          {errors.patients && <p className="spt-error" id="spt-err-patients">{errors.patients}</p>}
          {preview && <dl className="spt-preview" data-testid="preview-spt-patient">
            <div className="spt-preview__item">
              <dt>Patient ID</dt>
              <dd className="spt-patient-code">{preview.code}</dd>
            </div>
            <div className="spt-preview__item">
              <dt>Source</dt>
              <dd>
                <span className={`spt-source-badge spt-source-badge--${preview.source === 'spt' ? 'spt' : 'master'}`}>
                  {sourceLabel(preview.source)}
                </span>
              </dd>
            </div>
            <div className="spt-preview__item spt-preview__item--name">
              <dt>Name</dt>
              <dd>{preview.name}</dd>
            </div>
            <div className="spt-preview__item">
              <dt>Gender</dt>
              <dd>{formatGender(preview.gender)}</dd>
            </div>
            <div className="spt-preview__item">
              <dt>Age</dt>
              <dd className="spt-num-inline">{preview.age != null && preview.age !== '' ? preview.age : '—'}</dd>
            </div>
          </dl>}
          {!mrPortal && registering && <form className="spt-register" onSubmit={submitRegister} aria-labelledby="spt-h-reg" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); closeRegister(); } }} data-testid="form-spt-register">
            <div className="spt-register__head">
              <h3 id="spt-h-reg">Register SPT patient</h3>
              <p className="spt-card__sub">Saved for future SPT orders only. This does not create a Patient Master record or login account.</p>
            </div>
            {Object.keys(regErrors).length > 0 && <p role="alert" className="spt-error">Check the highlighted patient fields.</p>}
            <div className="spt-grid spt-register__fields">
              <div className="spt-field"><label htmlFor="spt-reg-name">Patient name</label>
                <input id="spt-reg-name" maxLength={100} ref={regName} className="spt-input" value={reg.name} onChange={(e) => setReg({ ...reg, name: e.target.value })} aria-invalid={Boolean(regErrors.name)} aria-describedby={regErrors.name ? 'spt-reg-name-err' : undefined} />
                {regErrors.name && <p className="spt-error" id="spt-reg-name-err">{regErrors.name}</p>}</div>
              <div className="spt-field"><label htmlFor="spt-reg-gender">Gender</label>
                <select id="spt-reg-gender" value={reg.gender} onChange={(e) => setReg({ ...reg, gender: e.target.value })} aria-invalid={Boolean(regErrors.gender)} aria-describedby={regErrors.gender ? 'spt-reg-gender-err' : undefined}>
                  <option value="">Select gender</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</select>
                {regErrors.gender && <p className="spt-error" id="spt-reg-gender-err">{regErrors.gender}</p>}</div>
              <div className="spt-field"><label htmlFor="spt-reg-age">Age</label>
                <input id="spt-reg-age" className="spt-input" inputMode="numeric" value={reg.age} onChange={(e) => setReg({ ...reg, age: e.target.value })} aria-invalid={Boolean(regErrors.age)} aria-describedby={regErrors.age ? 'spt-reg-age-err' : undefined} />
                {regErrors.age && <p className="spt-error" id="spt-reg-age-err">{regErrors.age}</p>}</div>
            </div>
            <div className="spt-actions">
              <button type="button" className="admin-button admin-button--secondary" onClick={closeRegister} data-testid="button-spt-register-cancel">Cancel registration</button>
              <button type="submit" className="admin-button" data-testid="button-spt-register-submit">Register patient</button>
            </div>
          </form>}
        </>}
        <div className="spt-patient-table">
        <DataTable columns={columns} rows={patients} rowKey={(p) => p.id} label="Selected patients (scrolls horizontally)" testIdPrefix="spt-patient"
          empty={<div className="spt-empty"><strong>No patients added</strong><p>{readOnly ? 'This order has no patients.' : mrPortal ? 'Search and add an existing patient above.' : 'Search and add an existing patient above, or use Register Patient.'}</p></div>} />
        </div>
        {patients.length > 0 && (readOnly || !mrPortal || total !== null) && <div className="spt-total">
          <span className="spt-total__label">{readOnly ? 'Saved total' : 'Entry total'}</span>
          <span className="spt-num spt-total__value" aria-live="polite" data-testid="text-spt-total">{readOnly ? record.total == null ? 'Pending pricing' : `INR ${record.total}` : money(total)}</span>
        </div>}
      </section>

      <section className="spt-card" aria-labelledby="spt-h-remarks">
        <div className="spt-card__head">
          <div className="spt-card__title">
            <h2 id="spt-h-remarks">Remarks</h2>
            {!readOnly && <span className="spt-optional-tag">Optional</span>}
          </div>
        </div>
        <div className="spt-field"><label htmlFor="spt-remarks" className="sr-only">Remarks</label>
          <textarea id="spt-remarks" aria-invalid={Boolean(errors.remarks)} aria-describedby={errors.remarks ? 'spt-remarks-error' : undefined} maxLength={4000} value={remarks} onChange={(e) => setRemarks(e.target.value)} disabled={readOnly} placeholder={readOnly ? 'No remarks' : 'Optional order remarks'} data-testid="input-spt-remarks" />{errors.remarks && <p id="spt-remarks-error" role="alert" className="spt-error">{errors.remarks}</p>}</div>
      </section>
      </fieldset>
      {decisionProps && mrPortal && <section className="spt-card" aria-labelledby="spt-h-review">
        <div className="spt-card__head">
          <h2 id="spt-h-review">Order review &amp; decision</h2>
        </div>
        <OrderApproval {...decisionProps} statusCapsule />
      </section>}
      {leaveDialog}
    </Shell>
  );
}

export default function SptOrderFormPage({ id, mode = 'view' }) {
  const BASE = useOrderBase('spt');
  const [order, setOrder] = useState(null), [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState(''), [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();
    setLoading(true); setError('');
    request(`/${id}`, { signal: controller.signal }).then((data) => { if (!controller.signal.aborted) setOrder(data); })
      .catch((e) => { if (!controller.signal.aborted) setError(e.message); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, revision]);
  if (loading) return <Shell breadcrumb={{ loading: true }}><div className="spt-card" role="status">Loading SPT order…</div></Shell>;
  if (id && (error || !order)) {
    return <Shell>
      <div className="admin-page-head"><div><h1>Order Unavailable</h1></div></div>
      <div className="spt-card" role="alert" data-testid="status-spt-missing">
        <p style={{ margin: 0, lineHeight: 1.5 }}>{error || 'This order was not found on the server. Check the link or return to all orders.'}</p>
        <div className="spt-actions"><button type="button" className="admin-button" onClick={() => setRevision((n) => n + 1)}>Retry</button><Link href={BASE} className="admin-button">All orders</Link></div>
      </div>
    </Shell>;
  }
  return <OrderForm key={`${id || 'new'}-${mode}`} order={order} mode={mode} />;
}
