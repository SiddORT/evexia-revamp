import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useLocation } from 'wouter';
import { ArrowLeft, ChevronDown, ChevronRight, RefreshCw, Search, Settings2 } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import Dialog from '../../components/admin/Dialog.jsx';
import ReferenceSelect from '../../components/admin/ReferenceSelect.jsx';
import InfoDisclosure from '../../components/admin/InfoDisclosure.jsx';
import ReserveMovementDialog from '../../components/admin/ReserveMovementDialog.jsx';
import TablePagination from '../../components/admin/TablePagination.jsx';
import useTablePagination from '../../hooks/useTablePagination.js';
import { getInHouseStock } from '../../services/inHouseStock.js';
import { reserveConfiguration } from '../../services/reserveDilution.js';
import { resolveReserveShortcut } from '../../services/reserveShortcut.js';
import { useAdminDateFormatters } from '../../components/admin/adminPreferences.js';
import { concentrationLabel, getMovement, isDilutedLot, isReserveLine, forgetMove, INVENTORY_INITIALIZATION_GUIDANCE, listReference, newKey, pendingMove, previewMovement, previewMovementEdit, reconcileMovement, rememberMove, saveMovement, saveMovementEdit, sumMilli, validateLines } from '../../services/serverInventory.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import { businessTextError } from '../../services/masterValidation.js';
import '../../mr.css';
import '../../moveStocks.css';
import '../../inventoryServer.css';

const BASE = '/admin/inventory/move-stocks';
const OTHER = '__other';
const OTHER_OPTION = [{ value: OTHER, label: 'Other (enter a name)' }];
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const validDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

const MAX_LOTS = 100;

function moveLotOriginLabel(lot) {
  if (isReserveLine(lot)) return 'In-house reserve';
  if (isDilutedLot(lot)) return 'In-house dilution';
  if (lot.source === 'adjustment') return 'Manual adjustment';
  if (lot.source === 'opening') return 'Opening stock';
  return lot.receiptNumber || (lot.itemKind === 'combo' ? 'Assembled combo' : 'Receipt unavailable');
}

function matchesLotQuery(lot, query, displayDate) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = [
    lot.productName,
    lot.itemKind !== 'combo' ? lot.categoryName : '',
    lot.itemKind !== 'combo' ? lot.allergenCode : '',
    lot.batchNo,
    moveLotOriginLabel(lot),
    lot.receiptNumber,
    lot.itemKind !== 'combo' ? lot.concentration : '',
    lot.itemKind !== 'combo' ? concentrationLabel(lot.concentration) : '',
    lot.expiryDate,
    lot.expiryDate ? displayDate(lot.expiryDate) : '',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

function lotGroupKey(lot) {
  const kind = lot.itemKind === 'combo' ? 'combo' : 'allergen';
  if (lot.productId) return `${kind}:id:${lot.productId}`;
  if (kind !== 'combo' && lot.allergenCode) return `${kind}:code:${String(lot.allergenCode).trim().toLowerCase()}`;
  return `${kind}:name:${String(lot.productName || lot.name || lot.id).trim().toLowerCase()}`;
}

function matchesGroupHeader(group, needle) {
  if (!needle) return true;
  const haystack = [
    group.productName,
    group.itemKind !== 'combo' ? group.categoryName : '',
    group.itemKind !== 'combo' ? group.allergenCode : 'assembled combo',
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  return haystack.includes(needle);
}

function groupLots(rows) {
  const map = new Map();
  for (const row of rows) {
    const { lot } = row;
    const key = lotGroupKey(lot);
    let group = map.get(key);
    if (!group) {
      group = {
        key,
        itemKind: lot.itemKind === 'combo' ? 'combo' : 'allergen',
        productId: lot.productId || null,
        productName: lot.productName || lot.name || 'Unnamed product',
        categoryName: lot.itemKind !== 'combo' ? (lot.categoryName || '') : '',
        allergenCode: lot.itemKind !== 'combo' ? (lot.allergenCode || '') : '',
        rows: [],
      };
      map.set(key, group);
    } else if (group.itemKind !== 'combo') {
      if (!group.allergenCode && lot.allergenCode) group.allergenCode = lot.allergenCode;
      if (!group.categoryName && lot.categoryName) group.categoryName = lot.categoryName;
    }
    group.rows.push(row);
  }
  return Array.from(map.values());
}

function formatGroupAvailable(rows, itemKind, initializationBlocked) {
  if (initializationBlocked) return 'Unavailable';
  const active = rows.filter((r) => !r.gone);
  if (!active.length) return 'Unavailable';
  const byUnit = new Map();
  for (const { lot } of active) {
    const unit = lot.unit || (itemKind === 'combo' ? 'combos' : 'ml');
    if (!byUnit.has(unit)) byUnit.set(unit, []);
    byUnit.get(unit).push(String(lot.available ?? '0').trim());
  }
  return Array.from(byUnit.entries())
    .map(([unit, values]) => {
      if (itemKind === 'combo' && values.every((v) => /^\d+$/.test(v))) {
        const total = values.reduce((acc, v) => acc + BigInt(v), 0n);
        return `${total.toString()} ${unit}`;
      }
      return `${sumMilli(values)} ${unit}`;
    })
    .join(' + ');
}

export default function MoveStockFormPage({ params } = {}) {
  const editId = params?.id || '';
  const isEdit = Boolean(editId);
  const [, navigate] = useLocation();
  const { date: displayDate } = useAdminDateFormatters();
  const lock = useRef(false);
  const lotSeq = useRef(0);
  const keyRef = useRef(null);
  const mounted = useRef(true);
  const [editState, setEditState] = useState({ loading: isEdit, error: '', blocked: '' });
  const [source, setSource] = useState(null);
  const [destination, setDestination] = useState(null);
  const [date, setDate] = useState(today);
  const [by, setBy] = useState(null);
  const [otherName, setOtherName] = useState('');
  // Selected lots keep their own metadata and exact typed quantity, independent of the refreshed list.
  const [picked, setPicked] = useState({});
  const [lots, setLots] = useState({ items: [], loading: false, error: '', loadedFor: '' });
  const [lotSearch, setLotSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState({});
  const [collapsedInSearch, setCollapsedInSearch] = useState({});
  const [errors, setErrors] = useState({});
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState('');
  const [review, setReview] = useState(null);
  const [uncertainKey, setUncertainKey] = useState(null);
  const [initializationBlocked, setInitializationBlocked] = useState(false);
  const [configuration, setConfiguration] = useState(null);
  const configurationTrigger = useRef(null);
  const [prefill, setPrefill] = useState({ loading: false, options: [], message: '' });
  const prefillTarget = useRef(null);
  const reviewButtonRef = useRef(null);
  const sourceId = source?.value || '';

  useEffect(() => { mounted.current = true; return () => { mounted.current = false; lotSeq.current++; }; }, []);

  const loadLots = useCallback(async (id) => {
    const mine = ++lotSeq.current;
    if (!id) { setLots({ items: [], loading: false, error: '', loadedFor: '' }); return; }
    setLots((s) => ({ ...s, loading: true, error: '' }));
    try {
      const all = []; let filtered = 0;
      do {
        const refParams = id === 'unallocated'
          ? { unallocated: true, offset: all.length, limit: 100 }
          : { source_id: id, offset: all.length, limit: 100 };
        if (editId) refParams.edit_movement_id = editId;
        const d = await listReference('lots', refParams);
        if (mine !== lotSeq.current) return;
        all.push(...d.items); filtered = d.filtered;
        if (!d.items.length) break;
      } while (all.length < filtered);
      setInitializationBlocked(false);
      setLots({ items: all, loading: false, error: '', loadedFor: id });
    } catch (e) {
      if (mine !== lotSeq.current) return;
      if (e.code === 'inventory_uninitialized') {
        setInitializationBlocked(true);
        setReview(null);
        setLots((s) => ({ ...s, loading: false, error: '', loadedFor: '' }));
      } else setLots((s) => ({ ...s, loading: false, error: e.message || 'Lots could not be loaded.' }));
    }
  }, [editId]);
  useEffect(() => { loadLots(sourceId); }, [sourceId, loadLots]);

  useEffect(() => {
    if (!editId) return;
    const c = new AbortController();
    setEditState({ loading: true, error: '', blocked: '' });
    getMovement(editId, c.signal)
      .then((data) => {
        if (c.signal.aborted) return;
        const srcOpt = data.source?.id
          ? { value: data.source.id, label: data.source.name }
          : { value: 'unallocated', label: 'Unallocated (opening stock, no location)' };
        setSource(srcOpt);
        setDestination(data.destination?.id ? { value: data.destination.id, label: data.destination.name } : null);
        setDate(data.date || today());
        if (data.deliveryMode === 'staff' && data.staffId) {
          setBy({ value: data.staffId, label: data.deliveredBy });
          setOtherName('');
        } else {
          setBy({ value: OTHER, label: 'Other (enter a name)' });
          setOtherName(data.deliveredBy || '');
        }
        const initialPicked = {};
        const initialExpanded = {};
        for (const line of data.lines || []) {
          const lot = { ...line, id: line.lotId, available: line.quantity };
          initialPicked[line.lotId] = {
            lot,
            quantity: String(line.quantity ?? ''),
            dilute: line.sourceKind === 'reserve' ? Boolean(line.dilutionFactor) : null,
            factor: line.dilutionFactor ? String(line.dilutionFactor) : '',
            resultingExpiryDate: line.dilutionFactor ? (line.resultingExpiryDate || null) : null,
          };
          initialExpanded[lotGroupKey(lot)] = true;
        }
        setPicked(initialPicked);
        setExpandedGroups(initialExpanded);
        setEditState({
          loading: false,
          error: '',
          blocked: data.editable ? '' : (data.editBlockedReason || 'This movement cannot be edited because its transferred stock has already been used.'),
        });
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          setEditState({ loading: false, error: e.message || 'Movement could not be loaded for editing.', blocked: '' });
        }
      });
    return () => c.abort();
  }, [editId]);

  /** Returns 'committed' | 'not_committed' | 'error'. Caller owns the lock. */
  async function runReconcile(key) {
    try {
      const r = await reconcileMovement(key);
      await forgetMove(key);
      if (!mounted.current) return r.state === 'committed' ? 'committed' : 'not_committed';
      if (r.state === 'committed') { keyRef.current = null; navigate(BASE); return 'committed'; }
      setUncertainKey(null); keyRef.current = null; setReview(null);
      setMessage('The earlier save was not committed and is now closed. Your draft is preserved; review it again to save.');
      return 'not_committed';
    } catch (e) {
      if (mounted.current) { setUncertainKey(key); setMessage(e.message || 'The earlier save outcome could not be checked.'); }
      return 'error';
    }
  }
  async function explicitReconcile(key) {
    if (lock.current) return;
    lock.current = true; setBusy('reconcile'); setMessage('');
    try { await runReconcile(key); } finally { lock.current = false; if (mounted.current) setBusy(''); }
  }
  useEffect(() => {
    let key = null;
    try { key = pendingMove()?.key || null; } catch (e) { setMessage(e.message); return; }
    if (key) { setUncertainKey(key); keyRef.current = key; explicitReconcile(key); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let active = true;
    const values = new URLSearchParams(window.location.search).getAll('reserve');
    if (!values.length) return;
    async function resolve() {
      try {
        setPrefill({ loading: true, options: [], message: 'Loading the selected reserve and current source locations…' });
        const resolved = await resolveReserveShortcut(values, {
          getReserve: getInHouseStock, getLocations: (params) => listReference('locations', params),
          pending: pendingMove, isCurrent: () => active,
        });
        if (!active || !resolved) return;
        const { options, reserveId } = resolved;
        setPrefill({ loading: false, options, reserveId, message: options.length > 1 ? 'This reserve has several current source locations. Choose one explicitly below.' : '' });
        if (options.length === 1) {
          prefillTarget.current = { reserveId, sourceId: options[0].value };
          setSource(options[0]);
        }
      } catch (e) {
        if (active) setPrefill({ loading: false, options: [], message: e.message || 'Reserve is missing or inaccessible. No batch was selected.' });
      }
    }
    resolve();
    return () => { active = false; prefillTarget.current = null; };
  }, []);

  const pickedList = Object.values(picked);
  const listed = new Map(lots.items.map((l) => [l.id, l]));
  const fresh = lots.loadedFor === sourceId && !lots.loading && !lots.error && !initializationBlocked;
  const unavailable = fresh ? pickedList.filter((p) => !listed.has(p.lot.id)) : [];
  const allRows = [...unavailable.map((p) => ({ lot: p.lot, gone: true })), ...lots.items.map((lot) => ({ lot, gone: false }))];
  const allGroups = groupLots(allRows);
  const searchNeedle = lotSearch.trim().toLowerCase();
  const filteredGroups = allGroups.reduce((acc, group) => {
    if (!searchNeedle) {
      acc.push({ ...group, visibleRows: group.rows, autoExpand: false });
      return acc;
    }
    const headerMatches = matchesGroupHeader(group, searchNeedle);
    const visibleRows = group.rows.filter(({ lot }) => matchesLotQuery(lot, lotSearch, displayDate));
    if (!visibleRows.length) return acc;
    acc.push({ ...group, visibleRows, autoExpand: !headerMatches });
    return acc;
  }, []);
  const lotsPagination = useTablePagination(filteredGroups);
  useEffect(() => {
    const target = prefillTarget.current;
    if (!target || lots.loading || lots.loadedFor !== target.sourceId) return;
    prefillTarget.current = null;
    try {
      if (pendingMove()) throw new Error('A previous movement needs recovery. No reserve selection was applied.');
      const lot = lots.items.find((l) => l.id === target.reserveId && isReserveLine(l));
      if (!lot) throw new Error('This exact reserve is no longer available at the chosen source. Refresh In-house Stock; no other batch was selected.');
      setPicked({ [lot.id]: { lot, quantity: lot.available, dilute: null, factor: '', resultingExpiryDate: null } });
      const targetGroupKey = lotGroupKey(lot);
      setExpandedGroups({ [targetGroupKey]: true });
      const targetGroupIndex = groupLots(lots.items.map((item) => ({ lot: item, gone: false }))).findIndex((g) => g.key === targetGroupKey);
      if (targetGroupIndex >= 0) {
        const targetPage = Math.floor(targetGroupIndex / lotsPagination.pageSize) + 1;
        if (targetPage !== lotsPagination.page) lotsPagination.setPage(targetPage);
      }
    } catch (e) { setPrefill((p) => ({ ...p, message: e.message })); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lots]);
  useEffect(() => {
    setLotSearch('');
    setCollapsedInSearch({});
    lotsPagination.resetPage();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceId]);
  const isGroupExpanded = (group) => (group.autoExpand ? !collapsedInSearch[group.key] : Boolean(expandedGroups[group.key]));
  const toggleGroup = (group) => {
    if (group.autoExpand) {
      setCollapsedInSearch((prev) => ({ ...prev, [group.key]: !prev[group.key] }));
    } else {
      setExpandedGroups((prev) => ({ ...prev, [group.key]: !prev[group.key] }));
    }
  };
  // Current balances win when the lot is still listed; otherwise the retained metadata is validated as unavailable.
  const selectedLines = pickedList.map((p) => ({ lot: listed.get(p.lot.id) || p.lot, quantity: p.quantity, dilute: p.dilute, factor: p.factor, resultingExpiryDate: p.resultingExpiryDate ?? null }));
  const setPick = (id, patch) => setPicked((p) => (id in p ? { ...p, [id]: { ...p[id], ...patch } } : p));
  const clear = (k) => setErrors((e) => ({ ...e, [k]: undefined }));
  const locked = Boolean(busy) || Boolean(review) || Boolean(uncertainKey) || prefill.loading || editState.loading || Boolean(editState.error) || Boolean(editState.blocked);

  function changeSource(_v, option) {
    prefillTarget.current = null;
    setSource(option ? { value: option.value, label: option.label } : null); setPicked({}); setExpandedGroups({}); setReview(null); setErrors({});
    setLots({ items: [], loading: Boolean(option), error: '', loadedFor: '' });
    if (destination?.value === option?.value) setDestination(null);
  }
  function togglePick(l) {
    clear('lines'); clear(l.id); clear(`${l.id}:dilute`); clear(`${l.id}:expiry`);
    if (!(l.id in picked) && Object.keys(picked).length >= MAX_LOTS) {
      setErrors((e) => ({ ...e, lines: `A movement can include at most ${MAX_LOTS} lots.` }));
      return;
    }
    setPicked((p) => {
      if (l.id in p) { const n = { ...p }; delete n[l.id]; return n; }
      if (Object.keys(p).length >= MAX_LOTS) return p;
      return { ...p, [l.id]: { lot: l, quantity: '', dilute: null, factor: '', resultingExpiryDate: null } };
    });
  }
  function validate() {
    const e = {};
    if (by?.value === OTHER && businessTextError(otherName)) e.deliveredBy = businessTextError(otherName);
    if (!source) e.sourceId = 'Select a source location.';
    if (!destination) e.destinationId = 'Select a destination location.';
    if (!validDay(date)) e.date = 'Enter a valid date.';
    if (!by) e.deliveredBy = 'Select staff or Other.';
    else if (by.value === OTHER && (!otherName.trim() || otherName.trim().length > 120)) e.deliveredBy = 'Enter the delivery name (up to 120 characters).';
    if (!selectedLines.length) e.lines = 'Select at least one lot to move.';
    else if (selectedLines.length > MAX_LOTS) e.lines = `A movement can include at most ${MAX_LOTS} lots.`;
    if (!fresh) e.lines = e.lines || 'Wait for current lot balances to load, or refresh them.';
    unavailable.forEach((p) => { e[p.lot.id] = 'This lot is no longer available at the source. Remove it to continue.'; });
    if (unavailable.length) e.lines = 'Remove lots that are no longer available before review.';
    Object.entries(validateLines(selectedLines).errors).forEach(([k, v]) => { if (!e[k]) e[k] = v; });
    selectedLines.forEach(({ lot, quantity }) => { if (lot.itemKind === 'combo' && !e[lot.id] && !/^[1-9]\d*(?:\.0{1,6})?$/.test(quantity.trim())) e[lot.id] = 'Assembled combos move only as positive whole combos.'; });
    selectedLines.forEach(({ lot, dilute, factor, resultingExpiryDate }) => {
      if (!isReserveLine(lot)) return;
      const validation = reserveConfiguration(lot, {
        quantity: picked[lot.id].quantity,
        dilute,
        factor,
        resultingExpiryDate,
        movementDate: date,
      });
      if (validation.errors.quantity) e[lot.id] = validation.errors.quantity;
      if (validation.errors.dilute) e[`${lot.id}:dilute`] = validation.errors.dilute;
      if (validation.errors.resultingExpiryDate) e[`${lot.id}:expiry`] = validation.errors.resultingExpiryDate;
    });
    const invalidSelected = selectedLines.filter(({ lot }) => e[lot.id] || e[`${lot.id}:dilute`] || e[`${lot.id}:expiry`]);
    if (invalidSelected.length && !e.lines) {
      e.lines = invalidSelected.length === 1
        ? 'Fix the highlighted error on your selected lot before review.'
        : `Fix the highlighted errors on ${invalidSelected.length} selected lots before review.`;
    }
    return e;
  }
  const buildBody = () => ({ sourceId: source.value === 'unallocated' ? null : source.value, destinationId: destination.value, date,
    deliveryMode: by.value === OTHER ? 'other' : 'staff', staffId: by.value === OTHER ? null : by.value,
    otherName: by.value === OTHER ? otherName.trim() : null,
    lines: selectedLines.map(({ lot, quantity, dilute, factor, resultingExpiryDate }) => (isReserveLine(lot)
      ? {
          lotId: lot.id,
          quantity: quantity.trim(),
          sourceKind: 'reserve',
          dilute,
          dilutionFactor: dilute ? Number(factor) : null,
          ...(dilute && resultingExpiryDate ? { resultingExpiryDate } : {}),
        }
      : { lotId: lot.id, quantity: quantity.trim(), sourceKind: 'inventory', dilute: null, dilutionFactor: null })) });

  async function submitReview(ev) {
    ev.preventDefault();
    if (lock.current || locked || initializationBlocked) return;
    const e = validate(); setErrors(e); setMessage('');
    if (Object.keys(e).length) {
      if (e.deliveredBy && by?.value === OTHER) document.getElementById('ms-other')?.focus();
      else {
        const invalidLine = selectedLines.find(({ lot }) => e[lot.id] || e[`${lot.id}:dilute`] || e[`${lot.id}:expiry`]);
        if (invalidLine) {
          const invalidLotId = invalidLine.lot.id;
          const targetGroupKey = lotGroupKey(invalidLine.lot);
          setExpandedGroups((prev) => ({ ...prev, [targetGroupKey]: true }));
          setCollapsedInSearch((prev) => {
            if (!prev[targetGroupKey]) return prev;
            const next = { ...prev };
            delete next[targetGroupKey];
            return next;
          });
          const filteredIndex = filteredGroups.findIndex((g) => g.key === targetGroupKey && g.visibleRows.some(({ lot }) => lot.id === invalidLotId));
          if (filteredIndex >= 0) {
            const targetPage = Math.floor(filteredIndex / lotsPagination.pageSize) + 1;
            if (targetPage !== lotsPagination.page) lotsPagination.setPage(targetPage);
          } else {
            const allIndex = allGroups.findIndex((g) => g.key === targetGroupKey);
            if (allIndex >= 0) {
              setLotSearch('');
              setCollapsedInSearch({});
              lotsPagination.setPage(Math.floor(allIndex / lotsPagination.pageSize) + 1);
            }
          }
        }
      }
      return;
    }
    lock.current = true; setBusy('preview');
    try {
      const pending = pendingMove();
      if (pending) {
        setUncertainKey(pending.key); keyRef.current = pending.key;
        if (await runReconcile(pending.key) !== 'not_committed') return;
      }
      const body = buildBody();
      const r = isEdit ? await previewMovementEdit(editId, body) : await previewMovement(body);
      if (!mounted.current) return;
      setReview({ body, movement: r.movement, token: r.reviewToken });
    } catch (err) {
      if (mounted.current) {
        if (err.code === 'inventory_uninitialized') { setInitializationBlocked(true); setReview(null); }
        else {
          setMessage(`${err.message || 'The movement could not be reviewed.'} Correct the highlighted choice or quantity; your draft is preserved.`);
          if (/stock|source|available/i.test(err.message || '')) loadLots(sourceId);
        }
      }
    }
    finally { lock.current = false; if (mounted.current) setBusy(''); }
  }
  async function confirm() {
    if (lock.current || !review || busy || uncertainKey || initializationBlocked) return;
    lock.current = true; setBusy('save'); setMessage('');
    const key = keyRef.current || (keyRef.current = newKey());
    let journaled = false;
    try {
      await rememberMove(key); journaled = true;
      if (isEdit) {
        await saveMovementEdit(editId, { ...review.body, reviewToken: review.token, idempotencyKey: key });
      } else {
        await saveMovement({ ...review.body, reviewToken: review.token, idempotencyKey: key });
      }
      try { await forgetMove(key); } catch (cause) {
        if (mounted.current) { setUncertainKey(key); setMessage(`The movement was saved, but its retry identity could not be cleared (${cause.message}). Check the save outcome to finish.`); }
        return;
      }
      keyRef.current = null;
      navigate(BASE);
    } catch (err) {
      if (!mounted.current) return;
      if (err.code === 'inventory_uninitialized') { setInitializationBlocked(true); setReview(null); }
      if (journaled) {
        // Sent or journaled: stay pending until /requests reconciliation closes or confirms it.
        setUncertainKey(key);
        setMessage(`${err.code === 'inventory_uninitialized' ? 'Inventory initialization is required.' : err.message || 'The save outcome is unknown.'} Check the save outcome before saving again. Your draft is preserved.`);
      } else { keyRef.current = null; setMessage(`${err.message || 'Nothing was sent.'} Your draft is preserved.`); }
    } finally { lock.current = false; if (mounted.current) setBusy(''); }
  }

  const err = (k) => errors[k] && <p id={`ms-${k}-error`} className="mr-form__error" role="alert">{errors[k]}</p>;
  const UNALLOCATED_SOURCE = [{ value: 'unallocated', label: 'Unallocated (opening stock, no location)' }];
  const staffFetch = (kind, params) => listReference(kind, params);
  const hasUnavailable = unavailable.length > 0;

  return <AdminLayout title={isEdit ? 'Edit Stock Movement' : 'Add Stock Movement'}><div className="move-stocks-page">
    <div className="admin-page-head"><div><h1>{isEdit ? 'Edit Stock Movement' : 'Add Stock Movement'}</h1></div>
      <div className="ms-head-actions"><button type="button" className="admin-button admin-button--secondary" onClick={() => navigate(BASE)} data-testid="button-back-move"><ArrowLeft size={16} /> All movements</button></div></div>
    {editState.loading && <div className="admin-feedback" role="status">Loading saved movement…</div>}
    {editState.error && <div className="admin-feedback admin-feedback--error" role="alert">{editState.error}</div>}
    {editState.blocked && <div className="admin-feedback admin-feedback--error" role="alert" data-testid="text-move-edit-blocked">{editState.blocked}</div>}
    {message && <div className="admin-feedback admin-feedback--error" role="alert">{message}</div>}
    {prefill.message && <div className="admin-feedback" role="status">{prefill.message}
      {prefill.options.length > 1 && !sourceId && <div className="ms-field"><label htmlFor="reserve-prefill-source">Current source for this reserve</label>
        <select id="reserve-prefill-source" className="mr-form__control" disabled={locked} value="" onChange={(e) => {
          const option = prefill.options.find((o) => o.value === e.target.value);
          if (!option) return;
          prefillTarget.current = { reserveId: prefill.reserveId, sourceId: option.value }; setSource(option); setPicked({});
        }}><option value="">Choose current source</option>{prefill.options.map((o) => <option key={o.value} value={o.value}>{o.label} · {o.quantity} ml</option>)}</select></div>}
    </div>}
    {initializationBlocked && <div className="admin-feedback admin-feedback--error inv-banner" role="alert">
      <div><strong>Receipt initialization review required</strong><p>{INVENTORY_INITIALIZATION_GUIDANCE}</p><p>Review and saving are blocked. After the operator confirms complete initialization, check the status here to reload balances.</p></div>
      <button type="button" className="admin-button admin-button--secondary" disabled={!sourceId || lots.loading || Boolean(busy)} onClick={() => loadLots(sourceId)}>{lots.loading ? 'Checking…' : 'Check initialization status'}</button>
    </div>}
    {uncertainKey && <div className="admin-feedback admin-feedback--error inv-banner" role="alert"><p>A previous save has an unchecked outcome. New saves are blocked until it is checked.</p>
      <button type="button" className="admin-button" disabled={Boolean(busy)} onClick={() => explicitReconcile(uncertainKey)}>{busy === 'reconcile' ? 'Checking…' : 'Check save outcome'}</button></div>}
    <section className="admin-panel" aria-label="New stock movement">
      <form onSubmit={submitReview} noValidate>
        <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        <div className="ms-form-body">
          <div className="ms-fields">
            <div className="ms-field"><label htmlFor="ms-source">Source location <span className="mr-form__required">*</span></label>
              <ReferenceSelect id="ms-source" label="Source location" kind="locations" fetchPage={staffFetch} showResultHint={false} pinned={UNALLOCATED_SOURCE} value={sourceId} selected={source} onChange={changeSource} disabled={locked} placeholder="Select source" invalid={Boolean(errors.sourceId)} describedBy={errors.sourceId ? 'ms-sourceId-error' : undefined} />{err('sourceId')}</div>
            <div className="ms-field"><label htmlFor="ms-dest">Destination location <span className="mr-form__required">*</span></label>
              <ReferenceSelect id="ms-dest" label="Destination location" kind="locations" fetchPage={staffFetch} showResultHint={false} value={destination?.value || ''} selected={destination} exclude={sourceId === 'unallocated' ? '' : sourceId} disabled={locked} onChange={(_v, o) => { setDestination(o ? { value: o.value, label: o.label } : null); clear('destinationId'); }} placeholder="Select destination" invalid={Boolean(errors.destinationId)} describedBy={errors.destinationId ? 'ms-destinationId-error' : undefined} />{err('destinationId')}</div>
            <div className="ms-field"><label htmlFor="ms-date">Date <span className="mr-form__required">*</span></label>
              <input id="ms-date" type="date" className="mr-form__control" value={date} onChange={(e) => { setDate(e.target.value); clear('date'); }} aria-invalid={Boolean(errors.date)} aria-describedby={errors.date ? 'ms-date-error' : undefined} data-testid="input-move-date" />{err('date')}</div>
            <div className="ms-field"><InfoDisclosure id="ms-by-info" title="Delivered by" text="Recorded delivery name only. It is not proof of who saved the movement; the server records the actor separately."><label htmlFor="ms-by">Delivered by <span className="mr-form__required">*</span></label></InfoDisclosure>
              <div className="ms-delivery-row">
                <ReferenceSelect id="ms-by" label="Delivered by" kind="staff" fetchPage={staffFetch} pinned={OTHER_OPTION} value={by?.value || ''} selected={by} disabled={locked} onChange={(_v, o) => { setBy(o ? { value: o.value, label: o.label } : null); clear('deliveredBy'); }} placeholder="Select active staff or Other" invalid={Boolean(errors.deliveredBy)} describedBy={errors.deliveredBy ? 'ms-deliveredBy-error' : undefined} />
                {by?.value === OTHER && <div><input id="ms-other" className="mr-form__control" aria-label="Delivery name" placeholder="Name of person delivering" value={otherName} maxLength={120} onChange={(e) => { setOtherName(e.target.value); clear('deliveredBy'); }} aria-invalid={Boolean(errors.deliveredBy)} aria-describedby={errors.deliveredBy ? 'ms-deliveredBy-error' : undefined} data-testid="input-move-delivered-by" /></div>}
              </div>
              {err('deliveredBy')}</div>
          </div>
          <fieldset className="ms-products" aria-describedby={errors.lines ? 'ms-lines-error' : undefined}>
            <legend className="ms-legend">Lots to move <span className="mr-form__required">*</span></legend>
            {sourceId && <div className="ms-lots-toolbar">
              <label className="admin-search">
                <Search size={16} aria-hidden="true" />
                <span className="sr-only">Search lots</span>
                <input
                  id="ms-lots-search"
                  type="search"
                  maxLength={200}
                  value={lotSearch}
                  onChange={(e) => { setLotSearch(e.target.value); setCollapsedInSearch({}); lotsPagination.resetPage(); }}
                  placeholder="Search product, Allergen ID, batch, origin, concentration or expiry"
                  data-testid="input-move-lots-search"
                />
              </label>
              <div className="ms-lots-toolbar__meta">
                {pickedList.length > 0 && (
                  <span className="ms-selected-summary" data-testid="text-move-selected-summary">
                    {pickedList.length} {pickedList.length === 1 ? 'batch' : 'batches'} selected
                  </span>
                )}
                <button
                  type="button"
                  className="admin-icon-button ms-refresh-button"
                  disabled={lots.loading || initializationBlocked}
                  onClick={() => loadLots(sourceId)}
                  aria-label={lots.loading ? 'Refreshing balances' : 'Refresh balances'}
                  title="Refresh balances"
                  data-testid="button-refresh-lots"
                >
                  <RefreshCw size={16} className={lots.loading ? 'ms-spin' : undefined} aria-hidden="true" />
                </button>
              </div>
            </div>}
            {lots.error && <div className="admin-feedback admin-feedback--error inv-banner" role="alert"><p>{lots.error}</p><button type="button" className="admin-button admin-button--secondary" onClick={() => loadLots(sourceId)}>Retry</button></div>}
            {hasUnavailable && <div className="admin-feedback admin-feedback--error" role="alert">{unavailable.length} selected lot{unavailable.length === 1 ? ' is' : 's are'} no longer available at this source. Remove {unavailable.length === 1 ? 'it' : 'them'} to continue.</div>}
            {!sourceId ? <div className="admin-empty" role="status"><strong>Select a source location</strong><p>Available receipt, opening and assembly lots at that source will be listed. Select Unallocated to allocate opening stock.</p></div>
              : initializationBlocked && !pickedList.length ? <div className="admin-empty" role="status"><strong>Balances unavailable pending receipt initialization review</strong><p>No partial balances can be used.</p></div>
              : lots.loading && !lots.items.length && !pickedList.length ? <div className="admin-empty" role="status"><strong>Loading lots…</strong></div>
              : !allGroups.length && lots.error ? null
              : !allGroups.length ? <div className="admin-empty" role="status" data-testid="text-move-empty-source"><strong>No stock at this source</strong><p>Choose another source that holds stock, or confirm inventory is initialized.</p></div>
              : !filteredGroups.length ? <div className="admin-empty" role="status" data-testid="text-move-empty-search"><strong>No matching lots</strong><p>Try a different product name, Allergen ID, batch, origin, concentration, or expiry.</p></div>
              : <><div className="admin-table-scroll ms-stock-table ms-stock-table--grouped" role="region" aria-label="Source lots" tabIndex={0} aria-busy={lots.loading}><table className="admin-table"><thead><tr><th scope="col">Sr. No.</th><th scope="col">Product / Allergen</th><th scope="col">Batches</th><th scope="col">Available</th><th scope="col">Selected</th></tr></thead><tbody>{lotsPagination.pageRows.map((group, index) => {
                const srNo = lotsPagination.startIndex + index + 1;
                const expanded = isGroupExpanded(group);
                const panelId = `ms-group-panel-${srNo}`;
                const selectedCount = group.rows.filter(({ lot }) => lot.id in picked).length;
                const hasError = group.rows.some(({ lot }) => Boolean(errors[lot.id] || errors[`${lot.id}:dilute`] || errors[`${lot.id}:expiry`]));
                const hasGone = group.rows.some((r) => r.gone);
                const totalBatches = group.rows.length;
                const visibleBatches = group.visibleRows.length;
                const availableText = formatGroupAvailable(group.rows, group.itemKind, initializationBlocked);
                const rowClass = [
                  'ms-group-row',
                  expanded ? 'ms-group-row--expanded' : '',
                  selectedCount > 0 ? 'ms-group-row--selected' : '',
                  hasError || hasGone ? 'ms-group-row--error' : '',
                ].filter(Boolean).join(' ');
                return <Fragment key={group.key}>
                  <tr className={rowClass} data-testid={`row-move-group-${group.productId || srNo}`}>
                    <td className="inv-mono">{srNo}</td>
                    <td>
                      <button
                        type="button"
                        className="ms-group-toggle"
                        aria-expanded={expanded}
                        aria-controls={panelId}
                        onClick={() => toggleGroup(group)}
                        data-testid={`button-toggle-group-${group.productId || srNo}`}
                      >
                        <span className="ms-group-toggle__icon" aria-hidden="true">
                          {expanded ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        </span>
                        <span className="ms-group-toggle__content">
                          <span className="ms-group-toggle__title">{group.productName}</span>
                          {group.itemKind !== 'combo' && group.categoryName && (
                            <span className="stock-sub" data-testid={`text-move-group-category-${group.productId || srNo}`}>
                              {group.categoryName}
                            </span>
                          )}
                          <span className="ms-group-toggle__meta">
                            {group.itemKind === 'combo'
                              ? <span className="ms-badge ms-badge--combo">Assembled combo</span>
                              : group.allergenCode
                                ? <span className="ms-badge ms-badge--code">{group.allergenCode}</span>
                                : null}
                            {hasGone && <span className="ms-badge ms-badge--danger">Unavailable lot</span>}
                            {hasError && !hasGone && <span className="ms-badge ms-badge--danger">Needs attention</span>}
                          </span>
                        </span>
                      </button>
                    </td>
                    <td>
                      <span className="ms-badge ms-badge--count">
                        {visibleBatches !== totalBatches
                          ? `${visibleBatches} of ${totalBatches} batches`
                          : `${totalBatches} ${totalBatches === 1 ? 'batch' : 'batches'}`}
                      </span>
                    </td>
                    <td className="inv-mono ms-group-available">{availableText}</td>
                    <td>
                      {selectedCount > 0
                        ? <span className="ms-badge ms-badge--selected">{selectedCount} of {totalBatches} selected</span>
                        : <span className="ms-group-none">None selected</span>}
                    </td>
                  </tr>
                  {expanded && <tr id={panelId} className="ms-group-detail-row">
                    <td colSpan={5}>
                      <div className="ms-batch-list" role="list" aria-label={`${group.productName} batches`}>
                        {group.visibleRows.map(({ lot: l, gone }) => {
                          const on = l.id in picked;
                          const batchHasError = Boolean(errors[l.id] || errors[`${l.id}:dilute`] || errors[`${l.id}:expiry`]) || gone;
                          const reservePreview = on && isReserveLine(l) ? reserveConfiguration(l, { ...picked[l.id], movementDate: date }) : null;
                          const batchClass = [
                            'ms-batch-row',
                            on ? 'ms-batch-row--selected' : '',
                            batchHasError ? 'ms-batch-row--error' : '',
                          ].filter(Boolean).join(' ');
                          return <div key={l.id} role="listitem" className={batchClass}>
                            <div className="ms-batch-row__check">
                              <input
                                type="checkbox"
                                id={`ms-p-${l.id}`}
                                checked={on}
                                disabled={initializationBlocked}
                                onChange={() => togglePick(l)}
                                aria-label={`Select ${l.productName}${l.itemKind !== 'combo' && l.allergenCode ? ` (${l.allergenCode})` : ''}, ${l.batchNo ? `batch ${l.batchNo}` : 'batch unavailable'}`}
                                data-testid={`checkbox-move-lot-${l.id}`}
                              />
                            </div>
                            <div className="ms-batch-row__info">
                              <div className="ms-batch-row__head">
                                <label htmlFor={`ms-p-${l.id}`} className="ms-batch-row__title">
                                  {l.batchNo ? `Batch ${l.batchNo}` : 'Batch unavailable'}
                                </label>
                                <span className={`ms-origin-pill${isReserveLine(l) ? ' ms-origin-pill--reserve' : isDilutedLot(l) ? ' ms-origin-pill--dilution' : ''}`}>
                                  {moveLotOriginLabel(l)}
                                </span>
                              </div>
                              <div className="ms-batch-row__meta">
                                {l.itemKind !== 'combo'
                                  ? <span>{concentrationLabel(l.concentration)}</span>
                                  : <span>Whole combos only{l.recipe ? ` · recipe v${l.recipe.version}` : ''}{l.mrp != null ? ` · MRP ${l.mrp}, selling ${l.sellingPrice}` : ''}</span>}
                                <span className="ms-batch-row__dot" aria-hidden="true">·</span>
                                <span>Exp {l.expiryDate ? displayDate(l.expiryDate) : 'unavailable'}</span>
                              </div>
                              {gone && <span className="mr-form__error">No longer available at this source</span>}
                            </div>
                            <div className="ms-batch-row__avail">
                              <span className="ms-batch-row__avail-label">Available</span>
                              <span className="inv-mono ms-batch-row__avail-value" data-testid={`text-move-available-${l.id}`}>
                                {gone || initializationBlocked ? 'Unavailable' : `${l.available} ${l.unit || 'ml'}`}
                              </span>
                            </div>
                            <div className="ms-batch-row__qty">
                              {on && isReserveLine(l) ? <div className="ms-reserve-compact">
                                <div>
                                  <strong>{picked[l.id].quantity || 'Not configured'} {picked[l.id].quantity ? l.unit || 'ml' : ''}</strong>
                                  <span className="stock-sub">{picked[l.id].dilute === true ? `${picked[l.id].factor}-fold dilution` : picked[l.id].dilute === false ? 'No dilution · reserve only' : 'Choose dilution in configuration'}</span>
                                  {reservePreview?.output && <span className="stock-sub">Output {reservePreview.output.quantity} {l.unit || 'ml'} · concentration {formatAllergenConcentration(reservePreview.output.concentration) || 'unavailable'}{reservePreview.output.expiryDate ? ` · exp ${displayDate(reservePreview.output.expiryDate)}` : ''}</span>}
                                </div>
                                <button
                                  type="button"
                                  className="admin-icon-button"
                                  disabled={gone || locked || initializationBlocked || !fresh}
                                  aria-label={`Configure reserve, ${l.productName}, batch ${l.batchNo || 'unavailable'}`}
                                  onClick={(e) => { configurationTrigger.current = e.currentTarget; setConfiguration(l); }}
                                >
                                  <Settings2 size={17} aria-hidden="true" />
                                </button>
                                {err(l.id)}{err(`${l.id}:dilute`)}{err(`${l.id}:expiry`)}
                              </div> : on ? <div className="ms-qty">
                                <label htmlFor={`ms-q-${l.id}`}>Source input quantity ({l.itemKind === 'combo' ? `${l.unit}, whole number` : l.unit || 'ml'})</label>
                                <input
                                  id={`ms-q-${l.id}`}
                                  className="mr-form__control"
                                  type="text"
                                  inputMode={l.itemKind === 'combo' ? 'numeric' : 'decimal'}
                                  autoComplete="off"
                                  value={picked[l.id].quantity}
                                  onChange={(e) => { const v = e.target.value; setPicked((p) => (l.id in p ? { ...p, [l.id]: { ...p[l.id], quantity: v } } : p)); clear(l.id); clear('lines'); }}
                                  aria-invalid={Boolean(errors[l.id])}
                                  aria-describedby={errors[l.id] ? `ms-q-${l.id}-error` : undefined}
                                  data-testid={`input-move-qty-${l.id}`}
                                />
                                {errors[l.id] && <p id={`ms-q-${l.id}-error`} className="mr-form__error" role="alert">{errors[l.id]}</p>}
                              </div> : <span className="mr-form__hint">Select batch first</span>}
                            </div>
                          </div>;
                        })}
                      </div>
                    </td>
                  </tr>}
                </Fragment>;
              })}</tbody></table></div>
              <TablePagination
                page={lotsPagination.page}
                pageCount={lotsPagination.pageCount}
                pageSize={lotsPagination.pageSize}
                filtered={filteredGroups.length}
                total={allGroups.length}
                label="products"
                onPageChange={lotsPagination.setPage}
                onPageSizeChange={lotsPagination.setPageSize}
                testId="text-move-lots-pagination"
              /></>}
            {errors.lines && <p id="ms-lines-error" className="mr-form__error" role="alert">{errors.lines}</p>}
          </fieldset>
        </div>
        </fieldset>
        <div className="ms-footer"><div className="ms-head-actions">
          <button type="button" className="admin-button admin-button--secondary" onClick={() => navigate(BASE)} disabled={busy === 'save'} data-testid="button-cancel-move">Cancel</button>
          <button type="submit" ref={reviewButtonRef} className="admin-button" disabled={locked || initializationBlocked || Boolean(configuration)} data-testid="button-review-move">{busy === 'preview' ? 'Reviewing…' : isEdit ? 'Review changes' : 'Review movement'}</button></div></div>
      </form>
    </section>
    {configuration && <ReserveMovementDialog lot={configuration} sourceName={source?.label} movementDate={date} applied={picked[configuration.id]} displayDate={displayDate} returnFocusRef={configurationTrigger}
      onClose={() => setConfiguration(null)} onApply={(draft) => {
        setPick(configuration.id, draft); clear(configuration.id); clear(`${configuration.id}:dilute`); clear(`${configuration.id}:expiry`); clear('lines'); setReview(null); setConfiguration(null);
      }} />}
    {review && <Dialog title={isEdit ? 'Review movement changes' : 'Review stock movement'} eyebrow="Move stocks" className="ms-review-dialog" returnFocusRef={reviewButtonRef}
      description="Server-reviewed summary. Nothing is saved until you confirm; changed inputs or balances need a new review."
      dismissDisabled={busy === 'save' || busy === 'reconcile'} onClose={() => { if (!busy && !uncertainKey) setReview(null); }}
      footer={<>
        <button type="button" className="admin-button admin-button--secondary" disabled={Boolean(busy) || Boolean(uncertainKey)} onClick={() => setReview(null)} data-testid="button-back-edit-move">Back to edit</button>
        {uncertainKey ? <button type="button" className="admin-button" disabled={Boolean(busy)} onClick={() => explicitReconcile(uncertainKey)} data-testid="button-reconcile-move">{busy === 'reconcile' ? 'Checking…' : 'Check save outcome'}</button>
          : <button type="button" className="admin-button" disabled={Boolean(busy) || initializationBlocked} onClick={confirm} data-testid="button-save-move">{busy === 'save' ? 'Saving…' : isEdit ? 'Confirm and update movement' : 'Confirm and move stock'}</button>}</>}>
      <div className="ms-review-content" data-testid="panel-move-review" aria-busy={busy === 'save'} role="region" aria-label="Movement review content" tabIndex={0}>
        {message && <div className="admin-feedback admin-feedback--error" role="alert">{message}</div>}
        {uncertainKey && <p className="admin-feedback admin-feedback--error" role="status">A save outcome is unchecked. Check it before saving again; your draft is preserved.</p>}
        <dl className="ms-review-summary">
          <div><dt>Source</dt><dd>{review.movement.source?.name || 'Unallocated'}</dd></div>
          <div><dt>Destination</dt><dd>{review.movement.destination?.name}</dd></div>
          <div><dt>Movement date</dt><dd>{displayDate(review.movement.date)}</dd></div>
          <div><dt>Delivered by</dt><dd>{review.movement.deliveredBy}</dd></div>
        </dl>
        <section className="movement-items" aria-label="Reviewed lines">
          <h3>Items to move</h3>
          {review.movement.lines.map((l) => { const diluted = Boolean(l.dilutionFactor); const allergenCode = l.itemKind !== 'combo' ? (l.allergenCode || listed.get(l.lotId)?.allergenCode || picked[l.lotId]?.lot?.allergenCode || '') : ''; const categoryName = l.itemKind !== 'combo' ? (l.categoryName || listed.get(l.lotId)?.categoryName || picked[l.lotId]?.lot?.categoryName || '') : ''; return <article className="movement-item" key={l.lotId}>
            <header className="movement-item__header">
              <div>
                <h4>{l.productName}</h4>
                {categoryName && (
                  <span className="movement-support" data-testid={`text-move-review-category-${l.lotId}`}>
                    {categoryName}
                  </span>
                )}
              </div>
              <div className="movement-item__meta">
                {allergenCode && <span className="movement-support">Allergen ID: {allergenCode}</span>}
                <span className="movement-item__batch">{l.batchNo ? `Batch ${l.batchNo}` : 'Batch unavailable'}</span>
                <span className="movement-support">{moveLotOriginLabel(l)}</span>
              </div>
            </header>
            <dl className="movement-facts movement-quantities">
              <div><dt>Consumed quantity</dt><dd>{l.quantity} {l.unit || 'ml'}</dd></div>
              <div><dt>Output quantity</dt><dd>{diluted ? l.resultingQuantity ?? 'unavailable' : l.resultingQuantity ?? l.quantity} {l.unit || 'ml'}</dd></div>
              {l.sourceKind === 'reserve' && <div><dt>Dilution</dt><dd>{diluted ? `${l.dilutionFactor}-fold` : 'Not diluted · reserve only'}</dd></div>}
            </dl>
            <div className="movement-balances">
              <section><h5>Source balance</h5><dl className="movement-facts">
                <div><dt>Before</dt><dd>{l.sourceBefore ?? 'unavailable'}</dd></div>
                <div><dt>After</dt><dd>{l.sourceAfter ?? 'unavailable'}</dd></div>
              </dl></section>
              <section><h5>Destination balance</h5><dl className="movement-facts">
                <div><dt>Before</dt><dd>{l.destinationBefore ?? 'unavailable'}</dd></div>
                <div><dt>After</dt><dd>{l.destinationAfter ?? 'unavailable'}</dd></div>
              </dl></section>
            </div>
            <dl className="movement-facts movement-supporting">
              <div><dt>Original concentration</dt><dd>{concentrationLabel(l.concentration)}</dd></div>
              {diluted && <div><dt>Resulting concentration</dt><dd>{concentrationLabel(l.resultingConcentration)} ({l.dilutionFactor}-fold)</dd></div>}
              <div><dt>Original expiry</dt><dd>{l.expiryDate ? displayDate(l.expiryDate) : 'unavailable'}</dd></div>
              {diluted && <div><dt>Resulting expiry</dt><dd>{l.resultingExpiryDate ? displayDate(l.resultingExpiryDate) : 'unavailable'}</dd></div>}
            </dl>
          </article>; })}
        </section>
      </div>
    </Dialog>}
  </div></AdminLayout>;
}
