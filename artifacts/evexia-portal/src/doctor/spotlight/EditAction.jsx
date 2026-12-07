import { useId } from 'react';
import { Link } from 'wouter';

/** One action across card/list/table and approved stories; capability stays server-owned. */
export default function EditAction({ record }) {
  const explanation = useId();
  if (record.editingAvailable === true) return <Link href={`/doctor/customer-spotlight/testimonials/${record.id}/edit`}
    className="admin-button admin-button--secondary" data-testid={`button-edit-${record.id}`}>Edit</Link>;
  return <span>
    <button type="button" className="admin-button admin-button--secondary" aria-disabled="true"
      aria-describedby={explanation} data-testid={`button-edit-${record.id}`}>Edit unavailable</button>
    <small className="spot-help" id={explanation}>Editing is unavailable until revision persistence is active and confirmed. Saved content is unchanged.</small>
  </span>;
}
