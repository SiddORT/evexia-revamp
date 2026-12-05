import { BookOpenText } from 'lucide-react';
import './spotlight.css';

export default function SuccessStories() {
  return <div className="spot">
    <div className="admin-page-head spot-head"><div>
      <p className="spot-eyebrow">Customer Spotlight</p>
      <h1 tabIndex={-1}>Success Stories</h1>
    </div></div>
    <section className="spot-empty" data-testid="empty-success-stories">
      <span className="spot-empty__mark" aria-hidden="true"><BookOpenText size={28} /></span>
      <h2>No success stories yet</h2>
      <p>This space is reserved for future stories. Nothing is published here, and testimonials are never turned into stories automatically.</p>
    </section>
  </div>;
}
