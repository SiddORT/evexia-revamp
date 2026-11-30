import { useEffect, useRef, useState } from 'react';
import { request } from '../../services/serverKits.js';
import { getSession } from '../../auth/adminSession.js';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { setNavigationGuard } from '../../auth/navigationGuard.js';
import './FreeKitSettings.css';

const blank = { mrCap: '', mrPeriod: 'financial_year', doctorCap: '', doctorPeriod: 'month' };
function checked(value) {
  const valid = Number.isSafeInteger(value?.version) && value.version >= 0
    && value.configured === (value.version > 0) && (!value.configured || ['mr', 'doctor'].every((key) =>
      Number.isSafeInteger(value.caps?.[`${key}Cap`]) && value.caps[`${key}Cap`] >= 0
      && ['financial_year', 'month'].includes(value.caps?.[`${key}Period`])));
  if (!valid) { const cause = new Error('The saved settings response could not be confirmed. Keep your entries and retry unchanged.'); cause.ambiguous = true; throw cause; }
  return value;
}

export default function FreeKitSettings() {
  const can = useResourceActions('setting_free_kit');
  const [saved, setSaved] = useState(null), [draft, setDraft] = useState(blank);
  const [busy, setBusy] = useState(false), [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState(''), [notice, setNotice] = useState('');
  const pending = useRef(null), sending = useRef(false);
  const owner = useRef(getSession().user?.id).current;
  useEffect(() => {
    const controller = new AbortController();
    request('/free-kit-settings', { signal: controller.signal }).then(checked).then((value) => {
      setSaved(value);
      if (value.caps) setDraft(Object.fromEntries(Object.entries(value.caps).map(([key, v]) => [key, String(v)])));
    }).catch((cause) => { if (!controller.signal.aborted) setError(cause.message); });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!busy && !uncertain) return undefined;
    const leave = setNavigationGuard(() => { setError('Keep Settings open and retry the unchanged save to confirm its outcome.'); return true; });
    const unload = (event) => { event.preventDefault(); event.returnValue = ''; };
    window.addEventListener('beforeunload', unload);
    return () => { leave(); window.removeEventListener('beforeunload', unload); };
  }, [busy, uncertain]);
  async function load() {
    if (sending.current) return;
    sending.current = true; setBusy(true); setError('');
    try { setSaved(checked(await request('/free-kit-settings'))); setNotice('Loaded saved settings below; your draft is unchanged. Compare before saving.'); }
    catch (cause) { setError(cause.message); }
    finally { sending.current = false; setBusy(false); }
  }
  async function save(event) {
    event.preventDefault();
    if (sending.current || !saved) return;
    if (!owner || getSession().user?.id !== owner) { setError('The signed-in account changed. Return with the original account.'); return; }
    if (!pending.current && !['mrCap', 'doctorCap'].every((key) => /^(0|[1-9]\d*)$/.test(draft[key])
      && Number(draft[key]) <= 2147483647)) { setError('Enter both caps as nonnegative whole order counts. Zero permits no free orders.'); return; }
    pending.current ||= { ...draft, mrCap: Number(draft.mrCap), doctorCap: Number(draft.doctorCap),
      expected_version: saved.version, idempotencyKey: crypto.randomUUID() };
    sending.current = true; setBusy(true); setError(''); setNotice('');
    try {
      const value = checked(await request('/free-kit-settings', { body: pending.current }));
      if (value.confirmedRequest !== pending.current.idempotencyKey) { const cause = new Error('The settings save could not be confirmed. Retry unchanged.'); cause.ambiguous = true; throw cause; }
      setSaved(value); pending.current = null; setUncertain(false); setNotice('Free kit limits saved. Existing marks and consumed slots are unchanged.');
    } catch (cause) {
      const unknown = Boolean(cause.ambiguous) || !cause.status || cause.status >= 500;
      setUncertain(unknown); setError(cause.message);
      if (!unknown) pending.current = null;
    } finally { sending.current = false; setBusy(false); }
  }
  return <section className="admin-panel admin-settings__section free-kit-settings" aria-labelledby="free-kit-settings-heading">
    <h2 id="free-kit-settings-heading">Free KIT Order Limits</h2>
    <p className="free-kit-settings__intro">Set independent free-order limits for each MR and Doctor. Both limits must allow the order.</p>
    {saved && <p className="free-kit-settings__saved" role="status">{saved.configured
      ? `Saved revision ${saved.version}: Per MR ${saved.caps.mrCap} / ${saved.caps.mrPeriod === 'month' ? 'Month' : 'Financial year'}; Per Doctor ${saved.caps.doctorCap} / ${saved.caps.doctorPeriod === 'month' ? 'Month' : 'Financial year'}.`
      : 'Not configured. Free marking is blocked until both caps and periods are explicitly saved.'}</p>}
    <form onSubmit={save}>
      <fieldset className="free-kit-settings__fieldset" disabled={!can.edit || busy || uncertain || !saved}><legend className="free-kit-settings__sr-only">Independent order-count caps</legend>
        <div className="free-kit-settings__grid">{[['mr', 'Per MR'], ['doctor', 'Per Doctor']].map(([key, label]) => <div className="free-kit-settings__card" key={key}>
          <h3>{label}</h3>
          <div className="free-kit-settings__fields">
          <div className="free-kit-settings__field">
          <label htmlFor={`free-${key}-cap`}>Order limit</label>
          <input id={`free-${key}-cap`} type="text" inputMode="numeric" required value={draft[`${key}Cap`]}
            aria-label={`${label} order limit`} aria-describedby="free-kit-limits-help"
            onChange={(event) => setDraft((v) => ({ ...v, [`${key}Cap`]: event.target.value }))} />
          </div>
          <div className="free-kit-settings__field">
          <label htmlFor={`free-${key}-period`}>Counting period</label>
          <select id={`free-${key}-period`} value={draft[`${key}Period`]}
            aria-label={`${label} counting period`}
            onChange={(event) => setDraft((v) => ({ ...v, [`${key}Period`]: event.target.value }))}>
            <option value="financial_year">Financial year</option><option value="month">Month</option>
          </select>
          </div>
          </div>
        </div>)}</div>
      </fieldset>
      <p id="free-kit-limits-help" className="free-kit-settings__help">Zero blocks free orders; both limits are required. Financial years run April–March; calendar months use Asia/Kolkata.</p>
      <details className="free-kit-settings__guidance"><summary>How limits are counted</summary>
        <p>Every permanent mark consumes one slot in each applicable period, even after rejection. Lowering a cap never rewrites history or refunds slots.</p>
      </details>
      {error && <p className="free-kit-settings__feedback free-kit-settings__feedback--error" role="alert">{error}</p>}
      {notice && <p className="free-kit-settings__feedback" role="status">{notice}</p>}
      <div className="free-kit-settings__actions">
      <button type="button" className="admin-button admin-button--secondary" disabled={busy || uncertain} onClick={load}>Load saved limits</button>
      <button type="submit" className="admin-button" disabled={!can.edit || busy || !saved}>{busy ? 'Saving…' : uncertain ? 'Retry unchanged save' : 'Save free-kit limits'}</button>
      </div>
    </form>
  </section>;
}
