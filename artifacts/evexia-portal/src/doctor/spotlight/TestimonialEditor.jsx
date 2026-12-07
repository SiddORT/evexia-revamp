import { useEffect, useState } from 'react';
import TestimonialForm from './TestimonialForm.jsx';
import { getTestimonial, errorText } from './spotlightApi.js';

export default function TestimonialEditor({ id, onSaved, onClose }) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setRecord(null); setError('');
    getTestimonial(id, controller.signal).then((data) => { if (!controller.signal.aborted) setRecord(data); })
      .catch((e) => { if (!controller.signal.aborted) setError(errorText(e, 'Saved testimonial could not be loaded.')); });
    return () => controller.abort();
  }, [id, attempt]);
  if (error) return <section className="spot"><h1 tabIndex={-1}>Edit Testimonial</h1><p role="alert">{error}</p>
    <button type="button" className="admin-button" onClick={() => setAttempt((n) => n + 1)}>Retry</button>
    <button type="button" className="admin-button admin-button--secondary" onClick={onClose}>Back to Testimonials</button></section>;
  if (!record) return <p role="status">Loading saved testimonial…</p>;
  return <TestimonialForm key={record.id} initialRecord={record} onSaved={onSaved} onClose={onClose} />;
}
