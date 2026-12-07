/** Current contacts for authoring only; never substituted into saved disclosures. */
export default function DoctorContactsStatus({ contacts, disabled = false }) {
  if (contacts.error) return <div className="spot-notice is-warn" role="alert">
    <p>{contacts.error} Current authoring choices are kept; a new design cannot be saved until contacts load.</p>
    <button type="button" className="admin-button admin-button--secondary" disabled={disabled} onClick={contacts.retry}>Retry Doctor contacts</button>
  </div>;
  if (!contacts.data) return <p className="spot-help" role="status">Loading current Doctor Master contacts for new designs… Saved disclosures remain unchanged.</p>;
  return <div className="spot-help">
    <p>Current Doctor Master contacts for new designs only. “Not provided” means the saved contact is absent, not that loading failed.</p>
    <dl>{[['Name', 'doctorName'], ['Email', 'doctorEmail'], ['Phone', 'doctorPhone'], ['Website', 'doctorWebsite']].map(([label, key]) =>
      <div key={key}><dt>{label}</dt><dd>{contacts.data[key] || 'Not provided'}</dd></div>)}</dl>
  </div>;
}
