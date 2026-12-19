import { Link } from 'wouter';
import { Eye } from 'lucide-react';
import { statusPill, useDate } from './common.jsx';
import { formatBalance } from '../services/openingBalanceValidation.js';
import DoctorOrders from './DoctorOrders.jsx';

export const dash = (value) => String(value ?? '').trim() || '--';
const isInt = (v) => Number.isInteger(v) && v >= 0;

// Exact minor-unit formatting; never uses Number/parseFloat on money.
export function formatMinor(minor) {
  if (typeof minor !== 'string' || !/^-?\d+$/.test(minor.trim())) return null;
  let big = BigInt(minor.trim());
  const negative = big < 0n;
  if (negative) big = -big;
  const whole = (big / 100n).toString();
  const frac = (big % 100n).toString().padStart(2, '0');
  const grouped = whole.length > 3
    ? `${whole.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',')},${whole.slice(-3)}`
    : whole;
  return `${negative ? '-' : ''}\u20B9${grouped}.${frac}`;
}

// Exact decimal-string INR formatting; avoids Number/Intl precision loss.
export function formatRupee(value) {
  const raw = String(value ?? '').trim();
  if (!raw || !/^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/.test(raw)) return null;
  const normalized = raw.replace(/^([+-]?)\./, '$10.');
  const formatted = formatBalance(normalized);
  return formatted.startsWith('-') ? `-\u20B9${formatted.slice(1)}` : `\u20B9${formatted}`;
}

export function openingBalanceModel(doctor) {
  const ob = doctor?.openingBalance;
  if (!ob || typeof ob !== 'object' || ob.amount == null) {
    return { present: false, amountText: 'Not set', fyText: null };
  }
  const amountText = formatRupee(ob.amount);
  if (!amountText) return { present: false, amountText: 'Not set', fyText: null };
  const fyText = Number.isInteger(ob.startYear) && Number.isInteger(ob.endYear)
    ? `FY ${ob.startYear}\u2013${ob.endYear}`
    : null;
  return { present: true, amountText, fyText };
}

export function summaryModel(doctor) {
  const s = doctor?.orderSummary;
  if (!s || typeof s !== 'object' || !isInt(s.orderCount)) return { available: false };
  return {
    available: true,
    count: s.orderCount,
    pending: isInt(s.pendingFulfillment) ? s.pendingFulfillment : null,
    untracked: isInt(s.fulfillmentUntracked) ? s.fulfillmentUntracked : null,
    domains: Array.isArray(s.domains) ? s.domains : [],
  };
}

export const limitText = (v, money) => {
  const t = String(v ?? '').trim();
  if (!t) return 'Not set';
  if (money) return formatRupee(t) ?? `\u20B9${t}`;
  return t;
};

const daysLimitText = (v) => {
  const t = limitText(v);
  return t === 'Not set' ? 'Not set' : `${t} days`;
};

const discountText = (v) => {
  const t = String(v ?? '').trim();
  return t ? `${t}%` : '--';
};

const INVOICE_TYPES = { normal: 'Normal', gst: 'GST', detailed: 'Detailed' };
const formatInvoiceType = (v) => INVOICE_TYPES[String(v ?? '').trim().toLowerCase()] || dash(v);

const verificationPill = (v) => {
  if (v === 'verified') return <span className="mrw-pill mrw-pill--ok">Verified</span>;
  if (v === 'unverified') return <span className="mrw-pill">Unverified</span>;
  return statusPill(v);
};

function Metric({ label, children, note, wide = false }) {
  return <div className={`mrw-do-metric${wide ? ' mrw-do-metric--wide' : ''}`}><dt>{label}</dt><dd>{children}{note && <small>{note}</small>}</dd></div>;
}

export function DoctorSummary({ doctor }) {
  const m = summaryModel(doctor);
  const ob = openingBalanceModel(doctor);
  return <dl className="mrw-do-summary" aria-label={`Doctor summary for ${dash(doctor.name)}`}>
    <Metric label="Opening balance" note={ob.fyText || undefined} wide>{ob.amountText}</Metric>
    <Metric label="Total orders">{m.available ? m.count : 'Unavailable'}</Metric>
    <Metric label="Pending fulfillment" note={m.available && m.untracked ? `${m.untracked} untracked (SPT)` : undefined}>{m.available ? (m.pending ?? 'Unavailable') : 'Unavailable'}</Metric>
    <Metric label="Days limit">{daysLimitText(doctor.daysLimit)}</Metric>
    <Metric label="Payment limit">{limitText(doctor.paymentLimit, true)}</Metric>
  </dl>;
}

function DoctorDetailsLink({ doctor, className = '' }) {
  const label = `View details for ${dash(doctor.name)} (${dash(doctor.doctorNumber)})`;
  return <Link className={`mrw-do-link ${className}`} href={`/mr/doctors/${doctor.id}`} aria-label={label} title={label} data-testid={`link-doctor-details-${doctor.id}`}><Eye size={20} aria-hidden="true" /></Link>;
}

export function DoctorCard({ doctor }) {
  return <article className="mrw-do-card" data-testid={`card-doctor-${doctor.id}`}>
    <header>
      <div><h2>{dash(doctor.name)}</h2><p className="mrw-doctor-number">{dash(doctor.doctorNumber)}</p></div>
      {statusPill(doctor.status)}
    </header>
    <p className="mrw-do-clinic">{dash(doctor.clinicName)}</p>
    <DoctorSummary doctor={doctor} />
    <p className="mrw-do-secondary">Reg. {dash(doctor.registrationNumber)} · {dash(doctor.qualification)} · {dash(doctor.phoneDisplay)} · {dash(doctor.emailDisplay)}</p>
    <DoctorDetailsLink doctor={doctor} className="mrw-do-view" />
  </article>;
}

export function DoctorGrid({ records }) {
  return <div className="mrw-do-grid">{records.map((d) => <DoctorCard key={d.id} doctor={d} />)}</div>;
}

export function DoctorTable({ records, partial, serial }) {
  const heads = ['Sr No', 'Doctor / clinic', 'Orders', 'Opening balance', 'Configured limits', 'Details'];
  return <div className="mrw-card mrw-doctor-list" role="region" aria-label="Assigned doctor list">
    <table className="mrw-table mrw-doctor-table mrw-do-table">
      <caption className="sr-only">{partial ? 'Rows restart numbering in each bounded search section.' : 'Assigned doctors.'} Order totals cover all MR-owned saved orders for the doctor; opening balance shows the saved active financial-year starting position. On narrow screens each record stacks with labeled fields.</caption>
      <colgroup>{['52px', undefined, '16%', '18%', '20%', '64px'].map((width, i) => <col key={i} style={{ width }} />)}</colgroup>
      <thead><tr>{heads.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{records.map((d, index) => {
        const m = summaryModel(d);
        const ob = openingBalanceModel(d);
        return <tr key={d.id}>
          <td><span className="mrw-doctor-label" aria-hidden="true">{heads[0]}</span><div className="mrw-doctor-value">{serial(index)}</div></td>
          <td><span className="mrw-doctor-label" aria-hidden="true">{heads[1]}</span><div className="mrw-doctor-value">
            <strong>{dash(d.name)}</strong> {statusPill(d.status)}
            <div className="mrw-doctor-number">{dash(d.doctorNumber)} · Reg. {dash(d.registrationNumber)}</div>
            <div>{dash(d.clinicName)}</div>
            <div className="mrw-doctor-number">{dash(d.phoneDisplay)} · {dash(d.emailDisplay)}</div></div></td>
          <td><span className="mrw-doctor-label" aria-hidden="true">{heads[2]}</span><div className="mrw-doctor-value">{m.available ? (m.count ? `${m.count} total` : 'No orders') : 'Unavailable'}<div className="mrw-doctor-number">Pending fulfillment: {m.available ? (m.pending ?? 'Unavailable') : 'Unavailable'}</div>{m.untracked > 0 && <div className="mrw-doctor-number">{m.untracked} SPT orders: fulfillment not tracked</div>}</div></td>
          <td><span className="mrw-doctor-label" aria-hidden="true">{heads[3]}</span><div className="mrw-doctor-value"><strong>{ob.amountText}</strong>{ob.fyText && <div className="mrw-doctor-number">{ob.fyText}</div>}</div></td>
          <td><span className="mrw-doctor-label" aria-hidden="true">{heads[4]}</span><div className="mrw-doctor-value"><div>Days: {daysLimitText(d.daysLimit)}</div><div className="mrw-doctor-number">Payment: {limitText(d.paymentLimit, true)}</div></div></td>
          <td><span className="mrw-doctor-label" aria-hidden="true">{heads[5]}</span><div className="mrw-doctor-value"><DoctorDetailsLink doctor={d} /></div></td>
        </tr>;
      })}</tbody>
    </table>
  </div>;
}

const Section = ({ title, className = '', children }) => <section className={`mrw-card mrw-do-section ${className}`.trim()}><h2>{title}</h2>{children}</section>;
const Fields = ({ rows, className = '' }) => <dl className={`mrw-dl ${className}`.trim()}>{rows.map(([l, v]) => <div className="mrw-profile-field" key={l}><dt>{l}</dt><dd>{dash(v)}</dd></div>)}</dl>;

export function DoctorDetailView({ doctor }) {
  const formatDate = useDate();
  const ob = openingBalanceModel(doctor);
  const addrParts = [['Address line 1', doctor.addressLine1], ['Address line 2', doctor.addressLine2], ['Landmark', doctor.landmark], ['City', doctor.city], ['State', doctor.state], ['Pincode', doctor.pincode], ['Country', doctor.country]];
  const shown = addrParts.filter(([, v]) => String(v ?? '').trim());
  return <div className="mrw-do-detail">
    <section className="mrw-card mrw-do-hero" aria-label="Doctor profile summary">
      <div className="mrw-do-hero__head">
        <div>
          <h2>{dash(doctor.name)}</h2>
          <p className="mrw-do-hero__sub">{dash(doctor.clinicName)} · {dash(doctor.doctorNumber)}</p>
        </div>
        <div className="mrw-do-hero__badges">
          {statusPill(doctor.status)}
          {verificationPill(doctor.verification)}
        </div>
      </div>
      <dl className="mrw-do-hero__stats">
        <div className="mrw-do-hero__stat">
          <dt>Opening balance</dt>
          <dd>{ob.amountText}{ob.fyText && <small>{ob.fyText}</small>}</dd>
        </div>
        <div className="mrw-do-hero__stat">
          <dt>Payment limit</dt>
          <dd>{limitText(doctor.paymentLimit, true)}</dd>
        </div>
        <div className="mrw-do-hero__stat">
          <dt>Days limit</dt>
          <dd>{daysLimitText(doctor.daysLimit)}</dd>
        </div>
        <div className="mrw-do-hero__stat">
          <dt>Order discount</dt>
          <dd>{discountText(doctor.orderDiscount)}</dd>
        </div>
      </dl>
    </section>
    <Section title="Profile & assignment"><Fields rows={[
      ['Doctor number', doctor.doctorNumber],
      ['Registration number', doctor.registrationNumber],
      ['Qualification', doctor.qualification],
      ['Clinic', doctor.clinicName],
      ['Date of joining', doctor.dateOfJoining ? formatDate(doctor.dateOfJoining) : '--'],
      ['Assigned MR', doctor.mrName],
      ['Zone', doctor.zoneId ? doctor.zoneName : 'Not set (legacy record)'],
      ...(doctor.hqId ? [['HQ', doctor.hqName]] : []),
      ...(doctor.areaId ? [['Area', doctor.areaName]] : []),
    ]} /></Section>
    <Section title="Contact & location">
      <h3 className="mrw-do-subhead">Contact (masked)</h3>
      <Fields rows={[
        ['Phone', doctor.phoneDisplay],
        ['Alternate phone', doctor.alternatePhoneDisplay],
        ['Email', doctor.emailDisplay],
      ]} />
      <h3 className="mrw-do-subhead mrw-do-subhead--spaced">Clinic address</h3>
      {shown.length ? <Fields rows={shown} /> : <p className="mrw-notice">No address available.</p>}
    </Section>
    <Section title="Commercial & compliance" className="mrw-do-section--wide"><Fields className="mrw-do-dl--two" rows={[
      ['Opening balance', ob.fyText ? `${ob.amountText} (${ob.fyText})` : ob.amountText],
      ['Invoice type', formatInvoiceType(doctor.invoiceType)],
      ['GST number', doctor.gstNumber],
      ['Drug licence number', doctor.drugLicenceNumber],
      ['Order discount', discountText(doctor.orderDiscount)],
      ['Days limit (configured)', daysLimitText(doctor.daysLimit)],
      ['Payment limit (configured)', limitText(doctor.paymentLimit, true)],
    ]} /></Section>
    <DoctorOrders doctorId={doctor.id} />
  </div>;
}
