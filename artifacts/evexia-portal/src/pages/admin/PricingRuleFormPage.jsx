import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import PricingPolicyWorkspace from '../../components/admin/PricingPolicyWorkspace.jsx';
import { useAdminSession } from '../../auth/AdminBoundary.jsx';
import { useResourceActions } from '../../auth/useMasterActions.js';
import { formatRuleLabel, getSavedCombinationRule } from '../../services/serverCombinationPricing.js';
import '../../pricingRules.css';

export default function PricingRuleFormPage({ id }) {
  const session = useAdminSession();
  const can = useResourceActions('pricing_rule');
  if (!can.mountedRead) return <AdminLayout title="Pricing Rules"><p role="alert">Pricing Rules access is not granted.</p></AdminLayout>;
  return <Entry key={session.user.id} id={id} />;
}
function Entry({ id }) {
  const [, navigate] = useLocation();
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!id) return undefined;
    const ctl = new AbortController();
    setRecord(null); setError('');
    getSavedCombinationRule(id, ctl.signal).then((value) => { if (!ctl.signal.aborted) setRecord(value); })
      .catch((cause) => { if (!ctl.signal.aborted) setError(cause.message); });
    return () => ctl.abort();
  }, [id, retry]);
  return <AdminLayout title={id ? 'Edit Pricing Rule' : 'Add Pricing Rule'} breadcrumb={{ label: record?.latest ? formatRuleLabel(record.latest) : '', loading: Boolean(id && !record && !error) }}><div className="pricing-rules-page">
    {id && !record ? <section className="admin-panel">
      <h1>{id ? 'Edit Pricing Rule' : 'Add Pricing Rule'}</h1>
      {error ? <div role="alert"><p>{error}</p><button type="button" className="admin-button" onClick={() => setRetry((n) => n + 1)}>Retry</button></div>
        : <p role="status">Loading rule…</p>}
      <button type="button" className="admin-button admin-button--secondary" onClick={() => navigate('/admin/pricing-rules')}>Back to Pricing Rules</button>
    </section> : <PricingPolicyWorkspace record={record} />}
  </div></AdminLayout>;
}
