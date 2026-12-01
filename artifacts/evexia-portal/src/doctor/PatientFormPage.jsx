import { useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import PatientForm from '../components/admin/PatientForm.jsx';
import { createDoctorPatient } from '../services/doctorPatients.js';
import { usePlatformConfirm } from '../components/PlatformConfirmation.jsx';

const LIST = '/doctor/patients';

export default function PatientFormPage({ onCreated }) {
  const [, navigate] = useLocation();
  const confirm = usePlatformConfirm();
  const [saving, setSaving] = useState(false);
  async function close() {
    if (await confirm('Discard this unsaved Patient draft and return to Patient Master?', { actionLabel: 'Discard draft' })) navigate(LIST);
  }
  async function save(values) {
    setSaving(true);
    try {
      await createDoctorPatient(values);
      onCreated();
      navigate(LIST);
      return { success: true };
    } finally { setSaving(false); }
  }
  return <>
    <div className="admin-page-head">
      <div><p className="admin-page-head__eyebrow">Patient Master / Add Patient</p>
        <h1 tabIndex={-1}>Add Patient</h1>
        <p className="admin-page-head__description">The new Patient is assigned to your signed-in Doctor account automatically.</p>
      </div>
      <button type="button" className="admin-button admin-button--secondary" disabled={saving} onClick={close}><ArrowLeft size={16} aria-hidden="true" /> Back to Patient Master</button>
    </div>
    <section className="admin-panel mr-form-page" aria-label="Add Patient">
      <PatientForm doctorCreation onSave={save} onClose={close} />
    </section>
  </>;
}
