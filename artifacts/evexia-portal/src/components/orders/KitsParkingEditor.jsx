import { useRef, useState } from 'react';
import { request } from '../../services/serverKits.js';
import { normalizeKitsAmount } from '../../services/kitsPricing.js';
import { useOrderActions } from './OrderPortalContext.jsx';
import useOrderDraftNavigation from './useOrderDraftNavigation.jsx';
import InfoDisclosure from '../admin/InfoDisclosure.jsx';

export default function KitsParkingEditor({ order, onSaved }) {
  const custom = useOrderActions('custom');
  const [value, setValue] = useState(order.businessParking ?? '');
  const [baseline, setBaseline] = useState(order.businessParking ?? '');
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef(null);
  const saving = useRef(false);
  const dirty = value !== baseline;
  const allowed = custom.canManageParking(order);
  const leave = useOrderDraftNavigation({
    dirty, pending: busy || uncertain,
    onBlocked: () => setMessage('Keep this draft open and retry the unchanged save to confirm its outcome.'),
  });
  async function save(event) {
    event.preventDefault();
    if (saving.current || !allowed || (!dirty && !pending.current)) return;
    try {
      if (!pending.current) pending.current = {
        businessParking: value === '' ? null : normalizeKitsAmount(value),
        expected_version: order.version, idempotencyKey: crypto.randomUUID(),
      };
    } catch {
      setMessage('Enter a nonnegative amount up to 999999999.99. Blank means missing; zero is valid.');
      return;
    }
    saving.current = true; setBusy(true); setMessage('');
    try {
      const saved = await request(`/${order.id}/business-parking`, { body: pending.current });
      if (saved?.id !== order.id || !Number.isSafeInteger(saved?.version)
          || saved.version <= pending.current.expected_version
          || (saved.businessParking !== null && typeof saved.businessParking !== 'string')) {
        const error = new Error('The saved Parking result could not be confirmed. Retry the unchanged save.');
        error.ambiguous = true;
        throw error;
      }
      const next = saved.businessParking ?? '';
      setValue(next); setBaseline(next); setUncertain(false); pending.current = null;
      onSaved(saved); setMessage('Business Parking saved. Invoice pricing is unchanged.');
    } catch (error) {
      const unknown = uncertain || Boolean(error.ambiguous);
      setUncertain(unknown);
      if (!unknown) pending.current = null;
      setMessage(error.message || 'Not saved. Your draft is preserved.');
    } finally { saving.current = false; setBusy(false); }
  }
  if (!custom.kits_parking && !dirty && !uncertain) return null;
  return <section className="admin-panel kits-panel kits-parking-card" aria-labelledby="kits-parking-title">
    <div className="kits-parking-card__head">
      <InfoDisclosure id="kits-parking-help" title="Business Parking"
        text="KIT contribution basis only; never an invoice charge. Blank means unavailable and zero is a real amount. Approved fulfillment stages also require Edit Orders After Approval. Returned and Free KIT orders stay locked.">
        <h2 id="kits-parking-title">Business Parking</h2>
      </InfoDisclosure>
    </div>
    <form className="kits-parking-form" onSubmit={save}>
      <div className="kits-parking-form__row">
        <label className="kits-field kits-parking-form__input">Amount (INR)<input inputMode="decimal" value={value}
          onChange={(event) => setValue(event.target.value)} disabled={!allowed || busy || uncertain} placeholder="Not entered" /></label>
        <div className="kits-actions kits-parking-form__actions">
          <button className="admin-button" disabled={!allowed || busy || (!dirty && !uncertain)}>
            {busy ? 'Saving…' : uncertain ? 'Retry unchanged save' : 'Save Parking'}</button>
          <button type="button" className="admin-button admin-button--secondary" disabled={busy || uncertain || !dirty}
            onClick={() => { setValue(baseline); setMessage(''); }}>Cancel</button>
        </div>
      </div>
      {message && <p className="kits-parking-form__status" role="status">{message}</p>}
      {!allowed && <p className="kits-parking-form__status" role="status">This saved order cannot currently receive Parking changes. Your draft is kept.</p>}
    </form>{leave}
  </section>;
}
