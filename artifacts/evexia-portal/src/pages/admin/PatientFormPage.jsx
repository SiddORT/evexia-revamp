import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, RefreshCw } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import PatientForm from '../../components/admin/PatientForm.jsx';
import { PatientHistoryDialog } from '../../components/admin/patientMapping/PatientMappingParts.jsx';
import { usePlatformConfirm } from '../../components/PlatformConfirmation.jsx';
import usePatients from '../../hooks/usePatients.js';
import '../../mr.css';

const LIST = '/admin/masters/patients';
export default function PatientFormPage({ id }) {
  const confirm = usePlatformConfirm();
  const [, navigate] = useLocation();
  const { records, error, loading, retry, add, edit, sessionEpoch } = usePatients({}, id || null);
  const [loaded, setLoaded] = useState(false);
  const [revision, setRevision] = useState(0);
  const [reconcile, setReconcile] = useState(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [reconciliationEpoch, setReconciliationEpoch] = useState(0);
  const reconcileFocus = useRef(null);
  const refreshing = useRef(false);
  useEffect(() => {
    if (!loading && !error) {
      setLoaded(true);
      if (refreshing.current) { refreshing.current = false; setRevision((n) => n + 1); }
    }
  }, [loading, error]);
  useEffect(() => {
    if (!loading && !error) setReconcile((old) => old?.reloading
      ? { ...old, reloading: false, currentLoaded: true } : old);
  }, [loading, error]);
  const patient = id ? records.find((record) => record.id === id) : null;
  const title = id ? 'Edit Patient record' : 'Add Patient record';
  async function refresh() {
    if (loaded && !await confirm('Discard this draft and load the latest saved Patient?', { actionLabel: 'Discard and reload' })) return;
    setReconcile(null); setHistoryOpen(false);
    refreshing.current = true;
    retry();
  }
  async function save(values) {
    const linkChanged = id && (values.doctorId || null) !== (patient?.doctorId || null);
    const result = await (id ? edit(id, values) : add(values));
    if (!result.success && linkChanged && (result.status === 409 || result.status >= 500 || result.ambiguous || !result.status)) {
      setReconcile({ currentLoaded: false, historyReviewed: false, reloading: false });
    }
    if (result.success) navigate(`${LIST}?saved=${id ? 'updated' : 'added'}`);
    return result;
  }
  return <AdminLayout title={title}>
    <div className="admin-page-head"><div><p className="admin-page-head__eyebrow">Masters / Patients / Patient Master</p><h1>{title}</h1><p className="admin-page-head__description">Protected shared Patient records.</p></div><button className="admin-button admin-button--secondary" type="button" onClick={() => navigate(LIST)}><ArrowLeft size={16} /> Back to Patient Master</button></div>
    {loading && !loaded ? <p className="admin-empty" role="status">Loading Patient form…</p> : (error && !loaded) || (id && !patient) ? <section className="admin-panel mr-form-page__recovery" role="alert">
      <h2>{error ? 'Patient records could not be loaded' : 'Patient record not found'}</h2><p>{error || 'Refresh records or return to Patient Master.'}</p><div className="mr-form__actions"><button className="admin-button admin-button--secondary" type="button" onClick={() => navigate(LIST)}>Return to Patient Master</button><button className="admin-button" type="button" onClick={refresh}><RefreshCw size={16} /> Refresh records</button></div>
    </section> : <section className="admin-panel mr-form-page" aria-label={title}>
      {error && <div className="admin-feedback admin-feedback--error" role="alert">{error} Saving is blocked. {reconcile ? 'Use assignment reconciliation to keep your draft, or explicitly discard and reload.' : 'Your draft is preserved; explicit refreshing will discard it.'}</div>}
      {reconcile && <div className="admin-feedback admin-feedback--error" role="alert">
        <p>The assignment save is stale or uncertain. Your complete form draft is kept. Review current state and history before saving again.</p>
        <button ref={reconcileFocus} type="button" className="admin-button admin-button--secondary" disabled={loading}
          onClick={() => { setReconcile((old) => ({ ...old, reloading: true, currentLoaded: false, historyReviewed: false })); retry(); }}>Reload current record without discarding draft</button>
        <button type="button" className="admin-button admin-button--secondary" disabled={!reconcile.currentLoaded || loading}
          onClick={() => setHistoryOpen(true)}>Review assignment history</button>
        <button type="button" className="admin-button" disabled={!reconcile.currentLoaded || !reconcile.historyReviewed || loading || Boolean(error)}
          onClick={() => { setReconcile(null); setReconciliationEpoch((value) => value + 1); }}>Use current version and review kept draft</button>
        <p>{reconcile.currentLoaded ? 'Current record loaded.' : 'Current record review required.'} {reconcile.historyReviewed ? 'History opened.' : 'History review required.'}</p>
      </div>}
      <PatientForm key={`${id || 'new'}-${revision}-${sessionEpoch}`} patient={patient} reconciliationEpoch={reconciliationEpoch}
        blocked={Boolean(error) || loading || Boolean(reconcile)} onSave={save} onClose={() => navigate(LIST)} onRefresh={refresh} />
      {historyOpen && patient && <PatientHistoryDialog patient={patient} returnFocusRef={reconcileFocus}
        onClose={() => setHistoryOpen(false)} onLoaded={() => setReconcile((old) => old && { ...old, historyReviewed: true })} />}
    </section>}
  </AdminLayout>;
}