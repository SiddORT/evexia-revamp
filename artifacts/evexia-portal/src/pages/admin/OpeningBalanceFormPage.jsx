import { hasRecordUpdate } from '../../services/recordUpdate.js';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { formatAdminTimestamp, useAdminPreferences } from '../../components/admin/adminPreferences.js';
import SearchableSelect from '../../components/admin/SearchableSelect.jsx';
import OpeningBalanceDoctorSelect from '../../components/admin/OpeningBalanceDoctorSelect.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import InfoDisclosure from '../../components/admin/InfoDisclosure.jsx';
import { createOpeningBalance, editOpeningBalance, getOpeningBalance } from '../../services/serverOpeningBalances.js';
import { validateBalance, formatBalance } from '../../services/openingBalanceValidation.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import '../../mr.css';
import '../../category.css';
import '../../openingBalance.css';

const PATH = '/admin/masters/opening-balances';
const empty = () => ({ startYear: String(new Date().getFullYear()), endYear: String(new Date().getFullYear() + 1), doctorId: '', amount: '', status: 'active' });
const fields = (row) => Object.fromEntries(['startYear', 'endYear', 'doctorId', 'amount', 'status'].map((k) => [k, String(row[k])]));
const option = (year) => ({ value: String(year), label: String(year) });

function YearField({ field, values, errors, onChange, disabled }) {
  const start = field === 'startYear';
  const low = start ? 1900 : 1901, high = start ? 9998 : 9999;
  const current = new Date().getFullYear();
  const rolling = Array.from({ length: 71 }, (_, i) => current + 30 - i).filter((y) => y >= low && y <= high);
  const saved = Number(values[field]);
  if (saved >= low && saved <= high && !rolling.includes(saved)) rolling.unshift(saved);
  const options = rolling.map(option);
  function search(query) {
    const term = query.trim();
    if (!term) return options;
    if (!/^\d{1,4}$/.test(term)) return [];
    // Bound the rendered results, not the valid year range; exact old years remain searchable.
    const result = [];
    for (let year = low; year <= high && result.length < 100; year++) if (String(year).includes(term)) result.push(option(year));
    return result;
  }
  const id = `opening-balance-${start ? 'start' : 'end'}-year`;
  return <div className="mr-form__field"><label className="mr-form__label" htmlFor={id}>Financial {start ? 'start' : 'end'} year *</label>
    <SearchableSelect id={id} label={`Financial ${start ? 'start' : 'end'} year`} value={values[field]} options={options} searchOptions={search} onChange={(value) => onChange(field, value)} placeholder="Search numeric year" invalid={Boolean(errors[field])} describedBy={errors[field] ? `${id}-error` : undefined} disabled={disabled} />
    {errors[field] && <p className="mr-form__error" id={`${id}-error`} role="alert">{errors[field]}</p>}
  </div>;
}

function BalanceForm({ record, onSave, onCancel, onReload, onPendingChange }) {
  const confirm = usePlatformConfirm();
  useAdminPreferences();
  const [values, setValues] = useState(() => record ? fields(record) : empty());
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const owner = getSession().user?.id;
    const unsub = subscribeSession(() => { if (getSession().user?.id !== owner) { setValues(empty()); setMessage(''); setErrors({}); } });
    return () => { alive.current = false; unsub(); };
  }, []);
  function update(field, value) {
    setValues((old) => ({ ...old, [field]: value, ...(field === 'startYear' ? { endYear: value ? String(Number(value) + 1) : '' } : {}) }));
    setErrors((old) => ({ ...old, [field]: undefined, ...(field === 'startYear' ? { endYear: undefined } : {}) }));
    if (!blocked) setMessage('');
  }
  async function submit(event) {
    event.preventDefault();
    if (busy.current || blocked) return;
    const errors = validateBalance(values);
    setErrors(errors);
    if (Object.keys(errors).length) return;
    const guard = reportingIdentityGuard();
    busy.current = true; setPending(true); onPendingChange(true); setMessage('');
    try { await onSave({ ...values, startYear: +values.startYear, endYear: +values.endYear, amount: values.amount.trim() }); }
    catch (cause) {
      try { guard(); } catch { return; }
      if (alive.current) { setMessage(cause.message); setBlocked(cause.code === 'opening_balance_stale' || cause.code === 'not_found' || Boolean(cause.ambiguous)); }
    } finally { busy.current = false; if (alive.current) { setPending(false); onPendingChange(false); } }
  }
  async function reload() {
    if (busy.current) return;
    if (!await confirm('Discard this draft and load current server details? If a save outcome was uncertain, inspect the list first.', { actionLabel: 'Discard and reload' })) return;
    if (busy.current || !alive.current) return;
    const guard = reportingIdentityGuard();
    busy.current = true; setPending(true); onPendingChange(true);
    try {
      const current = await onReload(); guard();
      if (alive.current) { setValues(current ? fields(current) : empty()); setErrors({}); setMessage('Current server details loaded.'); setBlocked(false); }
    } catch (cause) { try { guard(); } catch { return; } if (alive.current) setMessage(cause.message); }
    finally { busy.current = false; if (alive.current) { setPending(false); onPendingChange(false); } }
  }
  return <form className="ob-form" onSubmit={submit} noValidate>
    <div className="ob-form__body">
      {message && <div className="mr-form__notice mr-form__notice--error" role="alert"><p>{message}</p><button type="button" disabled={pending} className="admin-button admin-button--secondary" onClick={reload}><RefreshCw size={16} /> Reload current details and discard draft</button><button type="button" disabled={pending} className="admin-button admin-button--secondary" onClick={onCancel}>Inspect shared records</button></div>}
      <fieldset disabled={pending}><div className="ob-form__grid">
        <YearField field="startYear" values={values} errors={errors} onChange={update} disabled={pending} />
        <YearField field="endYear" values={values} errors={errors} onChange={update} disabled={pending} />
        <OpeningBalanceDoctorSelect value={values.doctorId} record={record} disabled={pending} error={errors.doctorId} onChange={(v) => update('doctorId', v)} />
        <div className="mr-form__field"><InfoDisclosure id="ob-credit-help" title="Credit balances" text="Negative amounts indicate a credit balance. Zero is allowed."><label className="mr-form__label" htmlFor="ob-amount">Opening balance *</label></InfoDisclosure><input id="ob-amount" className="mr-form__control" inputMode="decimal" value={values.amount} onChange={(e) => update('amount', e.target.value)} aria-invalid={Boolean(errors.amount)} aria-describedby={errors.amount ? 'ob-amount-error' : undefined} data-testid="input-opening-balance-amount" />{errors.amount && <p id="ob-amount-error" className="mr-form__error" role="alert">{errors.amount}</p>}</div>
        <div className="mr-form__field"><label className="mr-form__label" htmlFor="ob-form-status">Status *</label><select id="ob-form-status" className="mr-form__control" value={values.status} onChange={(e) => update('status', e.target.value)}><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
      </div></fieldset>
      {record && <div className="ob-form__audit"><span>Created by <strong>{record.createdBy}</strong> · {formatAdminTimestamp(record.createdAt)}</span>{hasRecordUpdate(record) && <span>Updated by <strong>{record.recordUpdate.by}</strong> · {formatAdminTimestamp(record.recordUpdate.at)}</span>}<span>Saved amount: {formatBalance(record.amount)}</span></div>}
    </div>
    <div className="ob-form__footer"><button type="button" disabled={pending} className="admin-button admin-button--secondary" onClick={onCancel}>Cancel</button><button type="submit" disabled={pending || blocked} className="admin-button" data-testid="button-save-opening-balance">{pending ? 'Saving…' : record ? 'Save changes' : 'Save opening balance'}</button></div>
  </form>;
}

export default function OpeningBalanceFormPage({ id, modal = false, onClose, onSaved }) {
  const [, navigate] = useLocation();
  const [record, setRecord] = useState(null);
  const [loading, setLoading] = useState(Boolean(id));
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const snapshot = useRef(null);
  const alive = useRef(true);
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  function pendingChange(value) { pending.current = value; setSaving(value); }
  function cancel() {
    if (pending.current) return;
    if (modal) onClose();
    else navigate(PATH);
  }
  useEffect(() => {
    alive.current = true;
    const owner = getSession().user?.id;
    const unsub = subscribeSession(() => { if (getSession().user?.id !== owner) { snapshot.current = null; setRecord(null); setError(''); } });
    return () => { alive.current = false; unsub(); };
  }, []);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    const guard = reportingIdentityGuard();
    setLoading(true);
    getOpeningBalance(id, controller.signal).then((row) => { guard(); if (!controller.signal.aborted) { snapshot.current = row; setRecord(row); setError(''); } })
      .catch((cause) => { try { guard(); } catch { return; } if (!controller.signal.aborted) setError(cause.message); })
      .finally(() => { if (!controller.signal.aborted && alive.current) setLoading(false); });
    return () => controller.abort();
  }, [id, revision]);
  async function save(values) {
    const guard = reportingIdentityGuard();
    await (id ? editOpeningBalance(snapshot.current, values) : createOpeningBalance(values));
    guard();
    if (alive.current) {
      if (modal) onSaved();
      else navigate(`${PATH}?saved=${id ? 'updated' : 'added'}`);
    }
  }
  async function reload() {
    if (!id) throw new Error('For an uncertain create, inspect the shared list before discarding or retrying this draft.');
    const guard = reportingIdentityGuard();
    const row = await getOpeningBalance(id); guard();
    if (alive.current) { snapshot.current = row; setRecord(row); }
    return row;
  }
  const title = id ? 'Edit opening balance' : 'Add opening balance';
  const form = <BalanceForm key={id || 'new'} record={record} onSave={save} onCancel={cancel} onReload={reload} onPendingChange={pendingChange} />;
  if (modal) return <Dialog title={title} eyebrow="Opening Balance Master" onClose={cancel} className="ob-add-dialog">{form}</Dialog>;
  return <AdminLayout title={title} breadcrumb={{ label: !error ? record?.doctorName : undefined, loading }}><div className="admin-page-head"><div><h1>{title}</h1><p className="admin-page-head__description">Assign a shared Doctor’s starting position to one financial year.</p></div><button disabled={saving} className="admin-button admin-button--secondary" onClick={cancel}><ArrowLeft size={16} /> Back to balances</button></div>
    {loading ? <p role="status">Loading opening balance…</p> : error || id && !record ? <section className="admin-panel" role="alert"><h2>Opening balance could not be loaded</h2><p>{error || 'Record unavailable.'}</p><button className="admin-button" onClick={() => setRevision((n) => n + 1)}>Retry</button></section> : <section className="admin-panel ob-form-panel">{form}</section>}
  </AdminLayout>;
}
