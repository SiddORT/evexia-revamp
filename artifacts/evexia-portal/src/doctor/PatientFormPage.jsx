import { useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft } from 'lucide-react';
import PatientForm from '../components/admin/PatientForm.jsx';
import InfoDisclosure from '../components/admin/InfoDisclosure.jsx';
import { createDoctorPatient } from '../services/doctorPatients.js';
import { usePlatformConfirm } from '../components/PlatformConfirmation.jsx';
import PortalBreadcrumbs from '../components/navigation/PortalBreadcrumbs.jsx';

const LIST = '/doctor/patients';

export default function PatientFormPage({ onCreated }) {
  const [, navigate] = useLocation();
  const confirm = usePlatformConfirm();
  const [saving, setSaving] = useState(false);
  async function close() {
    if (await confirm('Discard this unsaved Patient draft and return to Patient Master?', { actionLabel: 'Discard draft' })) navigate(LIST);
  }
  async function leaveFromBreadcrumb(href) {
    if (saving) return;
    if (href === LIST) return close();
    if (await confirm('Discard this unsaved Patient draft and leave this page?', { actionLabel: 'Discard draft' })) navigate(href);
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
    <PortalBreadcrumbs onNavigate={leaveFromBreadcrumb} />
    <div className="admin-page-head">
      <div>
        <InfoDisclosure id="doctor-patient-assignment-help" title="Add Patient"
          text="The new Patient is assigned to your signed-in Doctor account automatically.">
          <h1 tabIndex={-1} className="doctor-patient-help-heading">Add Patient</h1>
        </InfoDisclosure>
      </div>
      <button type="button" className="admin-button admin-button--secondary" disabled={saving} onClick={close}><ArrowLeft size={16} aria-hidden="true" /> Back to Patient Master</button>
    </div>
    <section className="admin-panel mr-form-page" aria-label="Add Patient">
      <PatientForm doctorCreation onSave={save} onClose={close} />
    </section>
  </>;
}
