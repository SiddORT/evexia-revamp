import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { containDialogTab } from './dialogKeyboard.js';
import { useAdminDateFormatters } from './adminPreferences.js';
import { fetchShipmentDetails, TYPE_LABELS } from '../../services/serverShipments.js';
import { moneyText, signedMoneyText } from '../../services/kitsPricing.js';
import { formatAllergenConcentration } from '../../services/allergenConcentrations.js';
import '../../poActivityDrawer.css';
import '../../inventoryServer.css';
import './ShipmentDetailsDrawer.css';

const NA = <span className="shipment-na">Unavailable</span>;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_TS = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;
const DATE_KEY = /(^date|Date|At)$/;

// Keys rendered in dedicated sections or purely technical/internal metadata.
const HANDLED_OR_INTERNAL_KEYS = new Set([
  // Header, summary & identity
  'id', 'sourceId', 'key', 'number', 'date', 'type', 'status', 'version',
  'paymentStatus', 'pricingState', 'orderBatchNo', 'orderBatch', 'poNumber',
  'irn', 'invoiceReference', 'freeKit',
  // Foreign keys & denormalized names
  'doctorId', 'mrId', 'patientId', 'patientIds', 'doctorName', 'mrName',
  // People & shipping
  'doctor', 'mr', 'patient', 'patients', 'patientCount',
  'recipient', 'shipping', 'other', 'billing', 'billTo', 'shipTo', 'address',
  // Order contents
  'groups', 'items', 'lines', 'allergens', 'products',
  'kit', 'lancets', 'applicators', 'tray', 'orderFor',
  'dosage', 'histamine', 'saline',
  // Billing & financial evidence
  'pricing', 'pricingBasis', 'pricingEvidence', 'pricingNeedsReview',
  'financialBreakdown', 'financialContribution', 'financialHistory',
  'gstEvidence', 'businessParking', 'price', 'amount', 'subtotal',
  'tax', 'discount', 'total', 'totalMinor', 'paymentDate', 'issueDate',
  // Remarks & files
  'remarks', 'notes', 'note', 'comments', 'attachments',
  // Fulfillment & internal workflow/capability metadata
  'shipment', 'shipmentHistory', 'decisionEligibility', 'mrEditable',
  'adminEditable', 'parkingEditable', 'irnCanRecord', 'irnCanCorrect',
  'irnCorrection', 'audit', 'approval', 'rejection', 'reviewDecision',
  'draftSavedAt', 'createdAt', 'updatedAt', 'createdBy', 'updatedBy',
  'materialConsumption', 'historicalGroups', 'historicalTotalMinor',
  'historicalPricingBasis', 'orderValueHistory', 'priceQuote',
  'proposedBalance', 'resultingOutstanding', 'finishedPreparation',
  'finishedReturn', 'finishedReuse', 'finishedFormulationBasis',
  'businessRevisions', 'cancellation',
]);

const humanLabel = (key) => String(key)
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[_-]+/g, ' ')
  .replace(/^./, (c) => c.toUpperCase());

const isBlank = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

function hasMeaningfulValue(v) {
  if (isBlank(v)) return false;
  if (Array.isArray(v)) return v.length > 0 && v.some(hasMeaningfulValue);
  if (typeof v === 'object') return Object.values(v).some(hasMeaningfulValue);
  return true;
}

function formatAddress(value) {
  if (isBlank(value)) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value !== 'object') return '';
  return ['line1', 'line2', 'landmark', 'city', 'state', 'pincode', 'country']
    .map((k) => value[k])
    .filter((part) => !isBlank(part))
    .map((part) => String(part).trim())
    .join(', ');
}

function formatMoney(value) {
  if (isBlank(value)) return null;
  const raw = String(value).trim();
  if (/^₹/.test(raw)) return raw;
  try {
    if (raw.startsWith('-')) return `−${moneyText(raw.slice(1))}`;
    return moneyText(raw);
  } catch {
    return raw;
  }
}

function formatMinorMoney(minor) {
  if (minor === null || minor === undefined || minor === '') return null;
  try {
    const n = BigInt(minor);
    const neg = n < 0n;
    const abs = neg ? -n : n;
    const decimal = `${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
    return neg ? `−${moneyText(decimal)}` : moneyText(decimal);
  } catch {
    return String(minor);
  }
}

function formatSigned(value) {
  if (isBlank(value)) return null;
  const raw = String(value).trim();
  try {
    if (raw.startsWith('-')) return signedMoneyText(raw);
    const formatted = moneyText(raw);
    return raw === '0' || raw === '0.00' ? formatted : `+${formatted}`;
  } catch {
    return raw;
  }
}

function statusTone(status) {
  if (status === 'Shipped') return 'shipped';
  if (status === 'Returned') return 'returned';
  return 'process';
}

function shippingPartyLabel(shipping) {
  if (!shipping || typeof shipping !== 'string') return '';
  const map = { doctor: 'Doctor', patient: 'Patient', mr: 'MR', other: 'Other' };
  return map[shipping.toLowerCase()] || humanLabel(shipping);
}

function pricingBasisLabel(basis) {
  if (basis === 'suborder_mrp_v1') return 'Suborder MRP';
  if (basis === 'allergen_rates') return 'Allergen rates';
  if (basis === 'legacy_bottle_mrp') return 'Legacy bottle MRP';
  return basis ? humanLabel(basis) : null;
}

function invoiceRefText(ref) {
  if (isBlank(ref)) return '';
  if (typeof ref === 'string') return ref.trim();
  if (typeof ref === 'object') return ref.number || ref.reference || ref.invoiceNumber || '';
  return String(ref);
}

function samePerson(a, b) {
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (a.id && b.id && String(a.id) === String(b.id)) return true;
  return (a.name || '') === (b.name || '')
    && (a.phone || '') === (b.phone || '')
    && formatAddress(a.address) === formatAddress(b.address);
}

function FallbackValue({ v, k = '', date, timestamp }) {
  if (isBlank(v)) return NA;
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (typeof v === 'number') return <span className="shipment-mono">{String(v)}</span>;
  if (typeof v === 'string') {
    if (DATE_KEY.test(k)) {
      if (ISO_DATE.test(v)) return date(v);
      if (ISO_TS.test(v)) return timestamp(v);
    }
    return v;
  }
  if (Array.isArray(v)) {
    if (!v.length) return <span className="shipment-na">None</span>;
    if (v.every((x) => x === null || typeof x !== 'object')) {
      return v.filter((x) => !isBlank(x)).map(String).join(', ') || NA;
    }
    return (
      <ul className="sd-fallback-list">
        {v.map((item, idx) => (
          <li key={idx}><FallbackValue v={item} date={date} timestamp={timestamp} /></li>
        ))}
      </ul>
    );
  }
  if (typeof v === 'object') {
    const entries = Object.entries(v).filter(([key, val]) => !key.endsWith('Id') && hasMeaningfulValue(val));
    if (!entries.length) return NA;
    return (
      <dl className="sd-fallback-dl">
        {entries.map(([key, val]) => (
          <div key={key}>
            <dt>{humanLabel(key)}</dt>
            <dd><FallbackValue k={key} v={val} date={date} timestamp={timestamp} /></dd>
          </div>
        ))}
      </dl>
    );
  }
  return String(v);
}

function PersonBlock({ role, person, isPatient = false }) {
  if (!person) return null;
  const obj = typeof person === 'string' ? { name: person } : person;
  const name = obj.name;
  const code = obj.code || obj.accountNumber || obj.employeeCode || '';
  const address = formatAddress(obj.address);
  const metaParts = [];
  if (isPatient) {
    if (!isBlank(obj.age)) metaParts.push(`${obj.age} yrs`);
    if (!isBlank(obj.gender)) metaParts.push(obj.gender);
  }
  if (!isBlank(obj.phone)) metaParts.push(obj.phone);
  if (!isBlank(obj.email)) metaParts.push(obj.email);
  if (!isBlank(obj.clinicName || obj.clinic || obj.hospital)) {
    metaParts.push(obj.clinicName || obj.clinic || obj.hospital);
  }
  if (!isBlank(obj.headquarter || obj.zone)) {
    metaParts.push([obj.headquarter, obj.zone].filter(Boolean).join(' · '));
  }

  return (
    <div className="sd-person">
      <div className="sd-person__head">
        <span className="sd-person__role">{role}</span>
        {code && <span className="sd-pill sd-pill--soft shipment-mono">{code}</span>}
      </div>
      <div className="sd-person__name">{name || NA}</div>
      {metaParts.length > 0 && <div className="sd-person__meta">{metaParts.join(' · ')}</div>}
      {address && <div className="sd-person__address">{address}</div>}
    </div>
  );
}

function ImmunotherapyContents({ order }) {
  const groups = Array.isArray(order.groups) ? order.groups : [];
  const evidenceGroups = Array.isArray(order.pricingEvidence?.groups) ? order.pricingEvidence.groups : [];
  const clinical = [
    !isBlank(order.dosage) && ['Dosage', order.dosage],
    !isBlank(order.histamine) && ['Histamine', `${order.histamine} mm`],
    !isBlank(order.saline) && ['Saline', `${order.saline} mm`],
  ].filter(Boolean);

  return (
    <section className="sd-section" aria-label="Order contents">
      <div className="sd-section__head">
        <h3>Allergens &amp; suborders</h3>
        {groups.length > 0 && <span className="sd-section__count">{groups.length} {groups.length === 1 ? 'group' : 'groups'}</span>}
      </div>
      {clinical.length > 0 && (
        <dl className="sd-clinical-strip">
          {clinical.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd className="shipment-mono">{v}</dd></div>
          ))}
        </dl>
      )}
      {!groups.length ? (
        <p className="sd-empty-note">No saved allergen groups recorded.</p>
      ) : (
        <div className="sd-groups">
          {groups.map((group, gi) => {
            const items = Array.isArray(group.items) ? group.items : [];
            const evidence = evidenceGroups[gi] || null;
            const category = evidence?.categoryName || group.category || '';
            const hasResult = items.some((it) => !isBlank(it?.result));
            const hasQty = items.some((it) => !isBlank(it?.extract) || !isBlank(it?.dilution));
            const hasRate = items.some((it) => !isBlank(it?.rate));
            const groupMrp = formatMoney(group.mrp);

            return (
              <div key={group.id || gi} className="sd-group">
                <div className="sd-group__head">
                  <div className="sd-group__title">
                    <span className="shipment-mono">{group.id || `Group ${gi + 1}`}</span>
                    {category && <span className="sd-pill sd-pill--soft">{category}</span>}
                  </div>
                  {groupMrp && <span className="sd-group__mrp shipment-mono">{groupMrp}</span>}
                </div>
                {!items.length ? (
                  <p className="sd-empty-note">No allergen items recorded in this group.</p>
                ) : (
                  <div className="sd-table-wrap">
                    <table className="sd-table">
                      <thead>
                        <tr>
                          <th scope="col">Allergen</th>
                          {hasResult && <th scope="col" className="sd-num">Result</th>}
                          {hasQty && <th scope="col" className="sd-num">Ext / Dil</th>}
                          {hasRate && <th scope="col" className="sd-num">Rate</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {items.map((item, ii) => {
                          const allergenName = item?.allergen?.name || item?.name || 'Saved allergen';
                          const rawConc = item?.allergen?.concentration ?? item?.concentration;
                          const conc = !isBlank(rawConc) ? formatAllergenConcentration(rawConc) : '';
                          const extDil = [
                            !isBlank(item?.extract) ? `${item.extract} ml` : null,
                            !isBlank(item?.dilution) ? `${item.dilution} ml` : null,
                          ].filter(Boolean).join(' / ');
                          return (
                            <tr key={`${item?.allergenId || ii}-${ii}`}>
                              <td>
                                <span className="sd-item-name">{allergenName}</span>
                                {conc && <span className="sd-item-sub">{conc}</span>}
                              </td>
                              {hasResult && <td className="sd-num shipment-mono">{!isBlank(item?.result) ? `${item.result} mm` : '—'}</td>}
                              {hasQty && <td className="sd-num shipment-mono">{extDil || '—'}</td>}
                              {hasRate && <td className="sd-num shipment-mono">{!isBlank(item?.rate) ? formatMoney(item.rate) : '—'}</td>}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

function KitsContents({ order }) {
  const k = order.kit || {};
  const p = order.pricing || null;
  const lineAmounts = p?.lineAmounts || {};
  const isFree = order.freeKit?.classification === 'Free kit';
  const showPricing = Boolean(p) && !isFree;

  const rows = [];
  if (k.product || k.volume || k.quantity) {
    const productDesc = k.product === 'Customized' && k.custom
      ? `Customized (${k.custom})`
      : (k.product || 'Standard');
    const detail = [productDesc, k.volume ? `${k.volume} ml` : null].filter(Boolean).join(' · ');
    rows.push({
      key: 'kit',
      name: 'Stallergo Skin Prick Kit',
      detail,
      qty: k.quantity || '—',
      rate: p?.kitRate,
      amount: lineAmounts.kit,
    });
  }
  if (!isBlank(order.lancets)) {
    rows.push({ key: 'lancets', name: 'Lancets', detail: '', qty: order.lancets, rate: p?.lancetsRate, amount: lineAmounts.lancets });
  }
  if (!isBlank(order.applicators)) {
    rows.push({ key: 'applicators', name: 'Applicators', detail: '', qty: order.applicators, rate: p?.applicatorsRate, amount: lineAmounts.applicators });
  }
  if (!isBlank(order.tray)) {
    rows.push({ key: 'tray', name: 'Tray', detail: '', qty: order.tray, rate: p?.trayRate, amount: lineAmounts.tray });
  }

  return (
    <section className="sd-section" aria-label="Order contents">
      <div className="sd-section__head">
        <h3>Kit &amp; consumables</h3>
        {!isBlank(order.orderFor) && <span className="sd-pill sd-pill--soft">For {order.orderFor}</span>}
      </div>
      {!rows.length ? (
        <p className="sd-empty-note">No kit or consumable items recorded.</p>
      ) : (
        <div className="sd-table-wrap">
          <table className="sd-table">
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" className="sd-num">Qty</th>
                {showPricing && <th scope="col" className="sd-num">Rate</th>}
                {showPricing && <th scope="col" className="sd-num">Amount</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>
                    <span className="sd-item-name">{r.name}</span>
                    {r.detail && <span className="sd-item-sub">{r.detail}</span>}
                  </td>
                  <td className="sd-num shipment-mono">{r.qty}</td>
                  {showPricing && <td className="sd-num shipment-mono">{!isBlank(r.rate) ? formatMoney(r.rate) : '—'}</td>}
                  {showPricing && <td className="sd-num shipment-mono">{!isBlank(r.amount) ? formatMoney(r.amount) : '—'}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function SptContents({ order }) {
  const patients = Array.isArray(order.patients) ? order.patients : [];
  const hasAmounts = patients.some((p) => !isBlank(p?.amount));

  return (
    <section className="sd-section" aria-label="Order contents">
      <div className="sd-section__head">
        <h3>SPT patients &amp; tests</h3>
        <span className="sd-section__count">{patients.length} {patients.length === 1 ? 'patient' : 'patients'}</span>
      </div>
      {!patients.length ? (
        <p className="sd-empty-note">No patients recorded for this SPT order.</p>
      ) : (
        <div className="sd-table-wrap">
          <table className="sd-table">
            <thead>
              <tr>
                <th scope="col" className="sd-idx">#</th>
                <th scope="col">Patient</th>
                <th scope="col">Source</th>
                {hasAmounts && <th scope="col" className="sd-num">Amount</th>}
              </tr>
            </thead>
            <tbody>
              {patients.map((p, idx) => {
                const sub = [
                  p?.code,
                  !isBlank(p?.age) ? `${p.age} yrs` : null,
                  p?.gender,
                ].filter(Boolean).join(' · ');
                const src = p?.source === 'spt' ? 'SPT' : p?.source === 'master' ? 'Master' : (p?.source ? humanLabel(p.source) : '—');
                return (
                  <tr key={p?.id || idx}>
                    <td className="sd-idx shipment-mono">{idx + 1}</td>
                    <td>
                      <span className="sd-item-name">{p?.name || NA}</span>
                      {sub && <span className="sd-item-sub">{sub}</span>}
                    </td>
                    <td><span className="sd-pill sd-pill--soft">{src}</span></td>
                    {hasAmounts && <td className="sd-num shipment-mono">{!isBlank(p?.amount) ? formatMoney(p.amount) : '—'}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function LupinContents({ order }) {
  const patients = Array.isArray(order.patients) ? order.patients : [];
  const count = order.patientCount ?? (patients.length || null);
  const metrics = [
    count != null && ['No. of patients', String(count)],
    !isBlank(order.price) && ['Price per test', formatMoney(order.price)],
    !isBlank(order.total) && ['Total', formatMoney(order.total)],
  ].filter(Boolean);

  return (
    <section className="sd-section" aria-label="Order contents">
      <div className="sd-section__head">
        <h3>Lupin tests &amp; patients</h3>
        {patients.length > 0 && <span className="sd-section__count">{patients.length} linked</span>}
      </div>
      {metrics.length > 0 && (
        <dl className="sd-clinical-strip">
          {metrics.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd className="shipment-mono">{v}</dd></div>
          ))}
        </dl>
      )}
      {patients.length > 0 && (
        <ul className="sd-patient-list">
          {patients.map((p, idx) => {
            const sub = [
              !isBlank(p?.age) ? `${p.age} yrs` : null,
              p?.gender,
              p?.phone,
            ].filter(Boolean).join(' · ');
            return (
              <li key={p?.id || idx} className="sd-patient-row">
                <div>
                  <span className="sd-item-name">{p?.name || NA}</span>
                  {sub && <span className="sd-item-sub">{sub}</span>}
                </div>
                {p?.code && <span className="sd-pill sd-pill--soft shipment-mono">{p.code}</span>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function GenericContents({ order, date, timestamp }) {
  const listKey = ['items', 'lines', 'products', 'allergens'].find((k) => Array.isArray(order[k]) && order[k].length > 0);
  if (!listKey) return null;
  const rows = order[listKey];
  return (
    <section className="sd-section" aria-label="Order contents">
      <div className="sd-section__head">
        <h3>Order items</h3>
        <span className="sd-section__count">{rows.length}</span>
      </div>
      <FallbackValue v={rows} date={date} timestamp={timestamp} />
    </section>
  );
}

function BillingSection({ type, order, date }) {
  const isFree = order.freeKit?.classification === 'Free kit';
  const ledgerRows = [];

  if (type === 'Kit' && order.pricing && !isFree) {
    const p = order.pricing;
    if (!isBlank(p.forwardingCharges)) ledgerRows.push(['Forwarding charges', formatMoney(p.forwardingCharges)]);
    if (!isBlank(p.gross)) ledgerRows.push(['Gross (incl. forwarding)', formatMoney(p.gross)]);
    if (!isBlank(p.discountAmount)) {
      const disc = p.discountType === 'percent' && !isBlank(p.discountValue)
        ? `Discount (${p.discountValue}%)`
        : 'Discount';
      ledgerRows.push([disc, formatMoney(p.discountAmount)]);
    }
    if (!isBlank(p.taxable)) ledgerRows.push(['Taxable value', formatMoney(p.taxable)]);
    if (!isBlank(p.gst)) {
      const gstLabel = p.taxPercentage != null ? `GST (${p.taxPercentage}%)` : 'GST';
      ledgerRows.push([gstLabel, formatMoney(p.gst)]);
    }
    if (!isBlank(p.total)) ledgerRows.push(['Total amount', formatMoney(p.total), 'total']);
  } else if (type === 'IT' && order.financialBreakdown) {
    const fb = order.financialBreakdown;
    if (!isBlank(fb.preDiscountAmount)) ledgerRows.push(['SUB MRP subtotal', formatMoney(fb.preDiscountAmount)]);
    if (!isBlank(fb.taxableAmount) && fb.taxableAmount !== fb.preDiscountAmount) {
      ledgerRows.push(['Taxable amount', formatMoney(fb.taxableAmount)]);
    }
    if (!isBlank(fb.gstAmount)) ledgerRows.push(['Applicable GST', formatMoney(fb.gstAmount)]);
    if (!isBlank(fb.discountAmount)) {
      const disc = fb.discountType === 'percent' && !isBlank(fb.discountValue)
        ? `Discount (${fb.discountValue}%)`
        : 'Discount';
      ledgerRows.push([disc, formatMoney(fb.discountAmount)]);
    }
    const hasRoundOff = fb.lastAmount != null || fb.roundOffAmount != null || fb.roundOffEnabled != null;
    if (!isBlank(fb.finalPayable)) {
      ledgerRows.push(['Final payable', formatMoney(fb.finalPayable), hasRoundOff ? 'subtotal' : 'total']);
    }
    if (hasRoundOff) {
      ledgerRows.push([
        `Round off${fb.roundOffEnabled === false ? ' (Off)' : ''}`,
        formatSigned(fb.roundOffAmount ?? '0.00'),
      ]);
      ledgerRows.push(['Last amount', formatMoney(fb.lastAmount ?? fb.finalPayable), 'total']);
    }
  } else if (type === 'IT' && order.totalMinor != null) {
    const basis = pricingBasisLabel(order.pricingBasis);
    if (basis) ledgerRows.push(['Pricing basis', basis, 'text']);
    ledgerRows.push(['Total amount', formatMinorMoney(order.totalMinor), 'total']);
  } else if (!isFree && (!isBlank(order.total) || !isBlank(order.subtotal) || !isBlank(order.tax))) {
    if (!isBlank(order.subtotal)) ledgerRows.push(['Subtotal', formatMoney(order.subtotal)]);
    if (!isBlank(order.discount)) ledgerRows.push(['Discount', formatMoney(order.discount)]);
    if (!isBlank(order.tax)) ledgerRows.push(['Tax', formatMoney(order.tax)]);
    if (!isBlank(order.total)) ledgerRows.push(['Total amount', formatMoney(order.total), 'total']);
  }

  const extras = [];
  if (type === 'Kit' && !isFree && !isBlank(order.businessParking)) {
    extras.push(['Business parking', formatMoney(order.businessParking), true]);
  }
  if (type === 'Kit' && !isFree && order.financialContribution?.state === 'Available') {
    const fc = order.financialContribution;
    if (!isBlank(fc.mrSales)) extras.push(['MR sales', signedMoneyText(fc.mrSales), true]);
    if (!isBlank(fc.mrAchievement)) extras.push(['MR achievement', signedMoneyText(fc.mrAchievement), true]);
  }
  if (!isBlank(order.pricingState) && !isFree) {
    extras.push(['Pricing state', order.pricingState, false]);
  }
  if (!isBlank(order.paymentDate)) {
    extras.push(['Payment date', ISO_DATE.test(order.paymentDate) ? date(order.paymentDate) : order.paymentDate, true]);
  }
  if (!isBlank(order.issueDate)) {
    extras.push(['Issue date', ISO_DATE.test(order.issueDate) ? date(order.issueDate) : order.issueDate, true]);
  }

  const billEntity = order.billing || order.billTo || null;
  const showBillTo = billEntity && !samePerson(billEntity, order.doctor);

  if (!isFree && !ledgerRows.length && !extras.length && !showBillTo) return null;

  return (
    <section className="sd-section" aria-label="Billing and payment">
      <div className="sd-section__head">
        <h3>Billing &amp; payment</h3>
      </div>
      {isFree && (
        <p className="sd-notice">Free kit — No charge, invoice, or financial contribution.</p>
      )}
      {ledgerRows.length > 0 && (
        <table className="sd-ledger" aria-label="Saved financial breakdown">
          <tbody>
            {ledgerRows.map(([k, v, kind]) => (
              <tr key={k} className={kind === 'total' ? 'sd-ledger__total' : kind === 'subtotal' ? 'sd-ledger__subtotal' : undefined}>
                <th scope="row">{k}</th>
                <td className={kind === 'text' ? undefined : 'shipment-mono'}>{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {extras.length > 0 && (
        <dl className="sd-meta-inline">
          {extras.map(([k, v, mono]) => (
            <div key={k}><dt>{k}</dt><dd className={mono ? 'shipment-mono' : undefined}>{v}</dd></div>
          ))}
        </dl>
      )}
      {showBillTo && (
        <div className="sd-bill-to">
          <PersonBlock role="Bill to" person={billEntity} />
        </div>
      )}
    </section>
  );
}

function RemarksAndFiles({ order }) {
  const remarks = order.remarks || order.notes || order.note || order.comments || '';
  const attachments = Array.isArray(order.attachments) ? order.attachments.filter(Boolean) : [];
  if (isBlank(remarks) && !attachments.length) return null;

  return (
    <section className="sd-section" aria-label="Remarks and attachments">
      <div className="sd-section__head">
        <h3>{!isBlank(remarks) && attachments.length ? 'Remarks & attachments' : !isBlank(remarks) ? 'Remarks' : 'Attachments'}</h3>
      </div>
      {!isBlank(remarks) && <p className="sd-remarks">{remarks}</p>}
      {attachments.length > 0 && (
        <ul className="sd-files">
          {attachments.map((file, idx) => (
            <li key={file.id || idx}>
              <span className="sd-files__name">{file.name || `Attachment ${idx + 1}`}</span>
              {file.restricted ? (
                <span className="sd-pill sd-pill--soft">Restricted</span>
              ) : file.state ? (
                <span className="sd-pill sd-pill--soft">{humanLabel(file.state)}</span>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function ShipmentHistorySection({ history, date, timestamp }) {
  if (!Array.isArray(history) || !history.length) return null;
  return (
    <details className="sd-details">
      <summary>Earlier shipment records ({history.length})</summary>
      <ol className="sd-history">
        {history.map((entry, idx) => (
          <li key={idx} className="sd-history__item">
            <div className="sd-history__head">
              <strong>{entry.courierName || entry.courier || 'Courier unavailable'}</strong>
              {entry.trackingId && <span className="shipment-mono sd-history__tracking">{entry.trackingId}</span>}
            </div>
            <dl className="sd-history__dates">
              <div><dt>Shipped</dt><dd>{entry.shippedAt ? timestamp(entry.shippedAt) : '—'}</dd></div>
              <div><dt>Expected</dt><dd>{entry.expectedDeliveryDate ? date(entry.expectedDeliveryDate) : '—'}</dd></div>
              <div><dt>Delivered</dt><dd>{entry.actualDeliveryDate ? date(entry.actualDeliveryDate) : '—'}</dd></div>
              {entry.returnedAt && <div><dt>Returned</dt><dd>{timestamp(entry.returnedAt)}</dd></div>}
            </dl>
          </li>
        ))}
      </ol>
    </details>
  );
}

export default function ShipmentDetailsDrawer({ row, onClose, returnFocusTo }) {
  const { date, timestamp } = useAdminDateFormatters();
  const dialogRef = useRef(null);
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = returnFocusTo || document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.showModal();
    return () => {
      dialog.close();
      document.body.style.overflow = previousOverflow;
      if (previousFocus?.isConnected) previousFocus.focus();
    };
  }, [returnFocusTo]);

  useEffect(() => {
    const c = new AbortController();
    setState({ data: null, loading: true, error: '' });
    fetchShipmentDetails(row, c.signal)
      .then((data) => { if (!c.signal.aborted) setState({ data, loading: false, error: '' }); })
      .catch((e) => { if (!c.signal.aborted) setState({ data: null, loading: false, error: e?.message || 'Shipment details could not be loaded.' }); });
    return () => c.abort();
  }, [row, tick]);

  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const b = event.currentTarget.getBoundingClientRect();
    if (event.clientX < b.left || event.clientX > b.right || event.clientY < b.top || event.clientY > b.bottom) onClose();
  }

  const rec = state.data?.record || null;
  const order = state.data?.order && typeof state.data.order === 'object' ? state.data.order : null;
  const activeType = rec?.type || row.type;
  const activeStatus = rec?.status || row.status;
  const activeNumber = rec?.number || row.number;
  const isFreeKit = rec?.paymentStatus === 'Free kit' || order?.freeKit?.classification === 'Free kit';

  // Summary strip facts (never duplicate header number, type, or shipment status).
  const batchNo = order?.orderBatchNo || order?.orderBatch?.number || '';
  const poNumber = order?.poNumber || '';
  const irnNumber = order?.irn?.number || '';
  const invoiceRef = invoiceRefText(order?.invoiceReference);

  const summaryItems = rec ? [
    { label: 'Order date', value: rec.date ? date(rec.date) : NA, mono: true },
    {
      label: 'Value',
      value: isFreeKit
        ? <span className="sd-pill sd-pill--accent">Free kit · No charge</span>
        : rec.value != null ? formatMoney(rec.value) : NA,
      mono: !isFreeKit && rec.value != null,
    },
    { label: 'Payment', value: rec.paymentStatus || order?.paymentStatus || NA },
    ...(!isBlank(batchNo) ? [{ label: 'Batch no.', value: batchNo, mono: true }] : []),
    ...(!isBlank(poNumber) ? [{ label: 'PO number', value: poNumber, mono: true }] : []),
    ...(!isBlank(irnNumber) ? [{ label: 'IRN', value: irnNumber, mono: true, wide: irnNumber.length > 24 }] : []),
    ...(!isBlank(invoiceRef) ? [{ label: 'Invoice ref.', value: invoiceRef, mono: true }] : []),
  ] : [];

  // Delivery details
  const recipientName = rec?.recipient || order?.recipient?.name || '';
  const recipientPhone = order?.recipient?.phone || '';
  const recipientAddress = rec?.address || formatAddress(order?.recipient?.address) || '';
  const shippingTo = shippingPartyLabel(order?.shipping);

  // People blocks
  const doctorPerson = order?.doctor || (rec?.doctor ? { name: rec.doctor } : null);
  const mrPerson = order?.mr || (rec?.mr ? { name: rec.mr } : null);
  const singlePatient = order?.patient || null;
  const showPeopleSection = Boolean(doctorPerson || mrPerson || singlePatient);

  // Unmapped saved business fields fallback (excludes internal/handled/empty keys).
  const extraKeys = order
    ? Object.keys(order).filter((k) => !HANDLED_OR_INTERNAL_KEYS.has(k) && !k.endsWith('Id') && hasMeaningfulValue(order[k]))
    : [];

  return (
    <dialog
      ref={dialogRef}
      className="po-activity-drawer shipment-drawer"
      aria-labelledby="shipment-drawer-heading"
      aria-describedby="shipment-drawer-description"
      onKeyDown={containDialogTab}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={closeOnBackdrop}
      data-testid="drawer-shipment-detail"
    >
      <header className="po-activity-drawer__header sd-header">
        <div className="sd-header__main">
          <div className="sd-header__meta">
            <span className="sd-order-no shipment-mono">{activeNumber}</span>
            <span className={`sd-type sd-type--${String(activeType || '').toLowerCase()}`}>
              {TYPE_LABELS[activeType] || activeType}
            </span>
            {activeStatus && (
              <span className={`shipment-pill shipment-pill--${statusTone(activeStatus)}`}>
                {activeStatus}
              </span>
            )}
          </div>
          <h2 id="shipment-drawer-heading">Shipment details</h2>
        </div>
        <button
          type="button"
          className="po-action po-activity-drawer__close"
          onClick={onClose}
          autoFocus
          aria-label="Close shipment details"
          title="Close shipment details"
          data-testid="button-close-shipment-detail"
        >
          <X size={18} aria-hidden="true" />
        </button>
      </header>

      <div className="po-activity-drawer__body sd-body" tabIndex={0} role="region" aria-label="Shipment detail content">
        <p id="shipment-drawer-description" className="sd-description">
          Saved order, people, items and delivery details.
        </p>

        {state.loading && (
          <div role="status" className="admin-empty shipment-drawer__skeleton">
            <span /><span /><span />
            <strong>Loading shipment details…</strong>
          </div>
        )}

        {state.error && (
          <div className="admin-feedback admin-feedback--error inv-banner" role="alert">
            <p>{state.error}</p>
            <button
              type="button"
              className="admin-button admin-button--secondary"
              onClick={() => setTick((t) => t + 1)}
              data-testid="button-retry-shipment-detail"
            >
              Retry
            </button>
          </div>
        )}

        {rec && (
          <>
            <section className="sd-summary" aria-label="Order summary">
              <dl className="sd-summary__grid">
                {summaryItems.map((item) => (
                  <div key={item.label} className={item.wide ? 'sd-summary__wide' : undefined}>
                    <dt>{item.label}</dt>
                    <dd className={item.mono ? 'shipment-mono' : undefined}>{item.value}</dd>
                  </div>
                ))}
              </dl>
            </section>

            <section className="sd-section sd-delivery" aria-label="Delivery and dispatch">
              <div className="sd-section__head">
                <h3>Delivery &amp; dispatch</h3>
                {shippingTo && <span className="sd-pill sd-pill--soft">To {shippingTo}</span>}
              </div>

              <div className="sd-delivery__recipient">
                <span className="sd-field-label">Recipient &amp; shipping address</span>
                <div className="sd-delivery__name">
                  {recipientName || NA}
                  {recipientPhone && <span className="sd-delivery__phone"> · {recipientPhone}</span>}
                </div>
                <div className="sd-delivery__address">{recipientAddress || NA}</div>
              </div>

              <dl className="sd-delivery__courier">
                <div>
                  <dt>Courier</dt>
                  <dd>{rec.courier || NA}</dd>
                </div>
                <div>
                  <dt>Tracking ID</dt>
                  <dd className={rec.trackingId ? 'shipment-mono' : undefined}>{rec.trackingId || NA}</dd>
                </div>
              </dl>

              <dl className="sd-delivery__dates">
                <div>
                  <dt>Shipped</dt>
                  <dd className={rec.shippedAt ? 'shipment-mono' : undefined}>
                    {rec.shippedAt ? timestamp(rec.shippedAt) : NA}
                  </dd>
                </div>
                <div>
                  <dt>Expected delivery</dt>
                  <dd className={rec.expectedDeliveryDate ? 'shipment-mono' : undefined}>
                    {rec.expectedDeliveryDate ? date(rec.expectedDeliveryDate) : NA}
                  </dd>
                </div>
                <div>
                  <dt>Actual delivery</dt>
                  <dd className={rec.actualDeliveryDate ? 'shipment-mono' : undefined}>
                    {rec.actualDeliveryDate ? date(rec.actualDeliveryDate) : NA}
                  </dd>
                </div>
              </dl>
            </section>
          </>
        )}

        {state.data && !order && (
          <p className="sd-empty-note">Saved order details are unavailable.</p>
        )}

        {order && (
          <>
            {showPeopleSection && (
              <section className="sd-section" aria-label="People">
                <div className="sd-section__head">
                  <h3>People</h3>
                </div>
                <div className="sd-people-grid">
                  {doctorPerson && <PersonBlock role="Doctor" person={doctorPerson} />}
                  {mrPerson && <PersonBlock role="MR" person={mrPerson} />}
                  {singlePatient && <PersonBlock role="Patient" person={singlePatient} isPatient />}
                </div>
              </section>
            )}

            {activeType === 'IT' && <ImmunotherapyContents order={order} />}
            {activeType === 'Kit' && <KitsContents order={order} />}
            {activeType === 'SPT' && <SptContents order={order} />}
            {activeType === 'Lupin' && <LupinContents order={order} />}
            {!['IT', 'Kit', 'SPT', 'Lupin'].includes(activeType) && (
              <GenericContents order={order} date={date} timestamp={timestamp} />
            )}

            <BillingSection type={activeType} order={order} date={date} />
            <RemarksAndFiles order={order} />
            <ShipmentHistorySection history={order.shipmentHistory} date={date} timestamp={timestamp} />

            {extraKeys.length > 0 && (
              <details className="sd-details">
                <summary>Additional saved details ({extraKeys.length})</summary>
                <dl className="sd-fallback-dl sd-fallback-dl--top">
                  {extraKeys.map((k) => (
                    <div key={k}>
                      <dt>{humanLabel(k)}</dt>
                      <dd><FallbackValue k={k} v={order[k]} date={date} timestamp={timestamp} /></dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </>
        )}
      </div>
    </dialog>
  );
}
