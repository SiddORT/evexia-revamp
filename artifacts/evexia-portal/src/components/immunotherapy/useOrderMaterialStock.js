import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { getSession, sessionEpoch, subscribeSession } from '../../auth/adminSession.js';
import { listStock } from '../../services/serverInventory.js';

const idKey = (id) => typeof id === 'string' ? id.toLowerCase() : '';
const micros = (value) => {
  if (typeof value !== 'string' || !/^\d{1,18}(?:\.\d{1,6})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'));
};
const decimal = (value) => value === null ? null : `${value / 1000000n}.${String(value % 1000000n).padStart(6, '0')}`;
const add = (a, b) => a === null || b === null ? null : a + b;

// Saved requirements and identities only; never select today's dilution material
// for a historical order, or add both component and per-allergen quantities.
export function orderMaterialReferences(order, allergensOnly = false) {
  const ids = new Set();
  const dilutions = new Map();
  const groups = order.groups || [];
  groups.forEach((group, index) => {
    (group.items || []).forEach((item) => { if (item.allergenId) ids.add(idKey(item.allergenId)); });
    if (allergensOnly) return;
    const components = order.pricingEvidence?.groups?.[index]?.components;
    const saved = Array.isArray(components) ? components.filter((c) => c.kind === 'dilution') : [];
    const requirements = saved.length ? saved : [{
      materialId: null, name: 'Dilution',
      quantityMl: (group.items || []).length
        ? decimal(group.items.reduce((sum, item) => add(sum, micros(item.dilution)), 0n))
        : null,
    }];
    requirements.forEach((component) => {
      const id = idKey(component.materialId);
      if (id) ids.add(id);
      const previous = dilutions.get(id);
      const amount = micros(component.quantityMl);
      dilutions.set(id, {
        id, name: component.name || 'Dilution',
        amount: previous ? add(previous.amount, amount) : amount,
      });
    });
  });
  return {
    ids: [...ids].filter(Boolean).sort(),
    dilutions: [...dilutions.values()].map((row) => ({ ...row, required: decimal(row.amount) })),
  };
}

export function stockQuantity(stock, id) {
  if (stock?.state !== 'ready') return null;
  const value = stock.rows?.[idKey(id)]?.quantity;
  return micros(value) === null ? null : value;
}

export default function useOrderMaterialStock(order, { enabled = true, allergensOnly = false, ownerId } = {}) {
  const session = useSyncExternalStore(subscribeSession, getSession, getSession);
  const owner = session.user?.id;
  const epoch = sessionEpoch();
  const references = useMemo(() => orderMaterialReferences(order || {}, allergensOnly), [order, allergensOnly]);
  const identities = references.ids.join(',');
  const [attempt, setAttempt] = useState(0);
  const key = enabled && order && owner && (!ownerId || ownerId === owner) && session.status === 'authenticated'
    ? `${owner}|${epoch}|${order.id}|${order.version}|${identities}|${attempt}` : null;
  const [state, setState] = useState({ key: null, state: 'loading', rows: {} });
  useEffect(() => {
    if (!key) return undefined;
    let active;
    const load = async () => {
      active?.abort();
      const controller = new AbortController();
      active = controller;
      setState({ key, state: 'loading', rows: {} });
      try {
        const ids = identities ? identities.split(',') : [];
        const rows = {};
        // Ordinary stock read, not an export. Bound each request to the API's
        // ID-string/page limits and do not traverse the complete catalogue.
        for (let offset = 0; offset < ids.length; offset += 80) {
          if (controller.signal.aborted || getSession().user?.id !== owner || sessionEpoch() !== epoch) return;
          const batch = ids.slice(offset, offset + 80);
          const data = await listStock({ product_ids: batch, stock_status: 'all', offset: 0, limit: batch.length }, controller.signal);
          if (data?.coverage?.complete !== true || !Array.isArray(data.items)
            || data.items.length !== data.filtered || data.items.some((row) => !batch.includes(idKey(row.productId)))) {
            throw new Error('Current stock coverage is unavailable.');
          }
          data.items.forEach((row) => { rows[idKey(row.productId)] = row; });
        }
        if (!controller.signal.aborted && getSession().user?.id === owner && sessionEpoch() === epoch) setState({ key, state: 'ready', rows });
      } catch {
        if (!controller.signal.aborted && getSession().user?.id === owner && sessionEpoch() === epoch) setState({ key, state: 'error', rows: {} });
      }
    };
    load();
    window.addEventListener('focus', load);
    return () => { active?.abort(); window.removeEventListener('focus', load); };
  }, [key, identities, owner, epoch]);
  const current = !key ? { state: 'error', rows: {} } : state.key === key ? state : { state: 'loading', rows: {} };
  return { ...current, dilutions: references.dilutions, refresh: () => setAttempt((n) => n + 1) };
}
