import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, Layers3, RefreshCw } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import CategoryTagsInput from '../../components/admin/CategoryTagsInput.jsx';
import InfoDisclosure from '../../components/admin/InfoDisclosure.jsx';
import { createProductCategory, editProductCategory, getProductCategory, listProductCategories } from '../../services/serverProductCategories.js';
import { normalizeCategoryName as normalizeName, validateProductCategory } from '../../services/productCategoryValidation.js';
import { getSession, reportingIdentityGuard, subscribeSession } from '../../auth/adminSession.js';
import '../../mr.css';
import '../../category.css';

const LIST = '/admin/masters/product-categories';
const empty = () => ({ name: '', description: '', status: 'active', tags: [] });
const serverDetails = (row) => `${row.name}; ${row.description}; ${row.status}; Tags: ${row.tags?.length ? row.tags.join(', ') : 'none'}`;

function CategoryForm({ record, onSave, onCancel, onRefresh }) {
  const [values, setValues] = useState(() => record ? { name: record.name, description: record.description, status: record.status, tags: record.tags || [] } : empty());
  const [tagQuery, setTagQuery] = useState('');
  const [errors, setErrors] = useState({});
  const [serverError, setServerError] = useState('');
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    const owner = getSession().user?.id;
    const unsubscribe = subscribeSession(() => {
      if (getSession().user?.id !== owner) { setValues(empty()); setTagQuery(''); setServerError(''); setErrors({}); }
    });
    return () => { alive.current = false; unsubscribe(); };
  }, []);
  function update(field, value) {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    // Keep uncertain/conflicting outcome visible until authoritative reconciliation.
    if (!blocked) setServerError('');
  }
  async function submit(event) {
    event.preventDefault();
    if (busy.current || blocked) return;
    const nextErrors = validateProductCategory(values);
    if (tagQuery.trim()) nextErrors.tags = 'Add the entered tag or clear the tag search before saving.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) { document.getElementById(`category-${Object.keys(nextErrors)[0]}`)?.focus(); return; }
    const guard = reportingIdentityGuard();
    busy.current = true; setPending(true); setServerError('');
    try {
      await onSave({ name: normalizeName(values.name), description: values.description.trim(), status: values.status, tags: values.tags });
    } catch (cause) {
      try { guard(); } catch { return; }
      if (alive.current) {
        if (cause.fields) setErrors((current) => ({ ...current, ...cause.fields }));
        setServerError(cause.message); setBlocked(cause.code === 'product_category_stale' || Boolean(cause.ambiguous) || cause.code === 'not_found');
      }
    } finally { busy.current = false; if (alive.current) setPending(false); }
  }
  async function reconcile() {
    if (busy.current) return;
    const guard = reportingIdentityGuard();
    busy.current = true; setPending(true);
    try {
      const current = await onRefresh(values); guard();
      if (!alive.current) return;
      setServerError(current ? `Current server record: ${serverDetails(current)}. Your draft is retained. Compare these details before saving again.` : 'No matching record exists. Your draft is retained; review before retrying.');
      setBlocked(false);
    } catch (cause) {
      try { guard(); } catch { return; }
      if (alive.current) setServerError(cause.message);
    } finally { busy.current = false; if (alive.current) setPending(false); }
  }
  return <form className="admin-category-form" onSubmit={submit} noValidate>
    <div className="admin-category-form__intro"><InfoDisclosure id="category-details-info" title="category details" text="Fields marked * are required. Records are shared on the server."><h2>Category details</h2></InfoDisclosure><Layers3 size={21} aria-hidden="true" /></div>
    <div className="mr-form__body">
      {serverError && <div className="mr-form__notice mr-form__notice--error" role="alert"><p>{serverError}</p><button type="button" disabled={pending} className="admin-button admin-button--secondary" onClick={reconcile}><RefreshCw size={16} /> Review current server details (keep draft)</button></div>}
      <div className="mr-form__grid">
        <div className="mr-form__field"><label className="mr-form__label" htmlFor="category-name">Allergen category name *</label><input id="category-name" className="mr-form__control" value={values.name} onChange={(event) => update('name', event.target.value)} placeholder="e.g. Diagnostic reagents" required aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'category-name-error' : undefined} data-testid="input-category-name" />{errors.name && <p id="category-name-error" className="mr-form__error" role="alert">{errors.name}</p>}</div>
        <div className="mr-form__field"><label className="mr-form__label" htmlFor="category-status">Status *</label><select id="category-status" className="mr-form__control" value={values.status} onChange={(event) => update('status', event.target.value)} required aria-invalid={Boolean(errors.status)} aria-describedby={errors.status ? 'category-status-error' : undefined} data-testid="select-category-status"><option value="" disabled>Select status</option><option value="active">Active</option><option value="inactive">Inactive</option></select>{errors.status && <p id="category-status-error" className="mr-form__error" role="alert">{errors.status}</p>}</div>
        <div className="mr-form__field mr-form__field--wide"><label className="mr-form__label" htmlFor="category-description">Description (optional)</label><textarea id="category-description" aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? 'category-description-error' : undefined} className="mr-form__control" value={values.description} onChange={(event) => update('description', event.target.value)} data-testid="input-category-description" />{errors.description && <p id="category-description-error" className="mr-form__error" role="alert">{errors.description}</p>}</div>
        <div className="mr-form__field mr-form__field--wide"><CategoryTagsInput value={values.tags}
          onChange={(tags) => update('tags', tags)} query={tagQuery} onQueryChange={setTagQuery}
          error={errors.tags} disabled={pending} /></div>
      </div>
    </div>
    <div className="mr-form__footer"><div className="mr-form__actions"><button type="button" disabled={pending} className="admin-button admin-button--secondary" onClick={onCancel}>Cancel</button><button type="submit" disabled={pending || blocked} className="admin-button" data-testid="button-save-category">{pending ? 'Saving…' : record ? 'Save changes' : 'Save category'}</button></div></div>
  </form>;
}

export default function ProductCategoryFormPage({ id }) {
  const [, navigate] = useLocation();
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(Boolean(id));
  const [revision, setRevision] = useState(0);
  const snapshot = useRef(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  useEffect(() => {
    const owner = getSession().user?.id;
    return subscribeSession(() => {
      if (getSession().user?.id !== owner) { snapshot.current = null; setRecord(null); }
    });
  }, []);
  useEffect(() => {
    let active = true;
    if (!id) return;
    const guard = reportingIdentityGuard();
    setLoading(true);
    getProductCategory(id).then((row) => { guard(); if (active) { snapshot.current = row; setRecord(row); setError(''); } })
      .catch((cause) => { try { guard(); } catch { return; } if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, revision]);
  async function refresh(values) {
    if (!id) {
      const result = await listProductCategories({ query: normalizeName(values.name), status: 'all', limit: 100, offset: 0 });
      const same = result.items.find((row) => normalizeName(row.name).toLowerCase() === normalizeName(values.name).toLowerCase());
      if (same) throw new Error(`A category with this name is already saved: ${serverDetails(same)}. Your draft is retained. Return to the list and inspect it instead of creating a duplicate.`);
      if (result.filtered > 100) throw new Error('More than 100 matches. Inspect the list before retrying.');
      return null;
    }
    const current = await getProductCategory(id);
    snapshot.current = current;
    return current;
  }
  async function save(values) {
    const guard = reportingIdentityGuard();
    await (id ? editProductCategory(snapshot.current, values) : createProductCategory(values));
    guard();
    if (alive.current) navigate(`${LIST}?saved=${id ? 'updated' : 'added'}`);
  }
  const title = id ? 'Edit Allergen Category' : 'Add Allergen Category';
  return <AdminLayout title={title} breadcrumb={{ label: record && !error && record.id === id ? record.name : undefined, loading }}>
    <div className="admin-page-head admin-category-form-head"><InfoDisclosure id="category-page-info" title={title.toLowerCase()} text="Manage a shared category’s name, description and availability."><h1>{title}</h1></InfoDisclosure><button className="admin-button admin-button--secondary" onClick={() => navigate(LIST)}><ArrowLeft size={16} /> Back to categories</button></div>
    {loading ? <p role="status">Loading category…</p> : error || (id && !record) ? <section className="admin-panel" role="alert"><h2>Allergen category could not be loaded</h2><p>{error || 'This category may have been deleted.'}</p><button className="admin-button" onClick={() => setRevision((value) => value + 1)}>Retry</button></section> : <section className="admin-panel" aria-label={title}><CategoryForm key={id || 'new'} record={record} onSave={save} onCancel={() => navigate(LIST)} onRefresh={refresh} /></section>}
  </AdminLayout>;
}
