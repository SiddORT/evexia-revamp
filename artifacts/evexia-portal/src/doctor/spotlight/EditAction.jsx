import { Link } from 'wouter';
import { Pencil } from 'lucide-react';

/** One action across card/list/table and approved stories; capability stays server-owned. */
export default function EditAction({ record }) {
  if (record.editingAvailable === true) {
    return <Link href={`/doctor/customer-spotlight/testimonials/${record.id}/edit`}
      className="admin-button admin-button--secondary spot-icon-btn" aria-label="Edit testimonial" title="Edit testimonial"
      data-testid={`button-edit-${record.id}`}><Pencil size={16} aria-hidden="true" /></Link>;
  }
  return <button type="button" className="admin-button admin-button--secondary spot-icon-btn" disabled
    aria-label="Edit testimonial unavailable" title="Edit testimonial unavailable"
    data-testid={`button-edit-${record.id}`}><Pencil size={16} aria-hidden="true" /></button>;
}
