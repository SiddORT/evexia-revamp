import '../../labelTemplateDocument.css';

const logoUrl = `${import.meta.env.BASE_URL}images/evexia-logo.png`;

function Arrow({ x }) {
  return <path transform={`translate(${x} 0)`} d="M26 0 L52 30 L38 30 L38 62 L14 62 L14 30 L0 30 Z" fill="#fff" stroke="#000" strokeWidth="3" />;
}

function BoxLabel({ m }) {
  const rows = [['Patient Name', m.patientName], ['Doctor Name', m.doctorName], ['Order Date', m.orderDate], ['Order Number', m.orderNumber]];
  const ys = [225, 265, 306, 336];
  return <svg className="label-document__svg" viewBox="40 26 910 548" aria-hidden="true" focusable="false">
    <rect x="0" y="0" width="950" height="580" fill="#fff" />
    <rect x="46" y="32" width="898" height="536" fill="none" stroke="#000" strokeWidth="5" />
    <text x="163" y="95" textAnchor="middle" fontSize="25" fontWeight="700">URGENT</text>
    <rect x="59" y="107" width="210" height="55" fill="none" stroke="#000" strokeWidth="1.5" />
    <text x="135" y="131" textAnchor="middle" fontSize="16" fontWeight="700">On Reciept Store</text>
    <text x="135" y="150" textAnchor="middle" fontSize="16" fontWeight="700">at</text>
    <path d="M240 122 V145 M216 150 H264" stroke="#000" strokeWidth="1.5" fill="none" />
    <text x="248" y="128" fontSize="7">8°C</text><text x="216" y="147" fontSize="7">4°C</text>
    <image href={logoUrl} x="345" y="55" width="300" height="105" preserveAspectRatio="xMidYMid meet" />
    <text x="360" y="157" fontSize="26" fontWeight="500">CE</text>
    <g transform="translate(782 73)"><Arrow x={0} /><Arrow x={62} /></g>
    <line x1="290" y1="166" x2="695" y2="166" stroke="#000" strokeWidth="2" />
    <line x1="290" y1="198" x2="695" y2="198" stroke="#000" strokeWidth="2" />
    <text x="492" y="191" textAnchor="middle" fontSize="23" fontWeight="500">Double Dilution Dose</text>
    {rows.map(([k, v], i) => <g key={k}>
      <text x="295" y={ys[i]} fontSize="22" fontWeight="500">{k}</text>
      <text x="456" y={ys[i]} fontSize="22" fontWeight="500">- {v}</text></g>)}
    <text x="706" y="232" fontSize="17" fontWeight="500">ALLERGENS -</text>
    {m.allergens.map((a, i) => <text key={i} x="704" y={258 + i * 26} fontSize="22" fontWeight="500">{i + 1}. {a}</text>)}
    <path d="M291 370 H331 L311 395 L331 420 H291 L311 395 Z" fill="#000" />
    <rect x="291" y="368" width="40" height="52" fill="none" stroke="#000" strokeWidth="3" />
    <line x1="376" y1="418" x2="468" y2="418" stroke="#000" strokeWidth="2" />
    <path d="M516 420 V398 L526 406 L536 398 L546 406 V392 H556 V420 Z" fill="none" stroke="#000" strokeWidth="2" />
    <line x1="600" y1="418" x2="692" y2="418" stroke="#000" strokeWidth="2" />
    <g fontSize="13" fontWeight="500">
      <text x="57" y="432" fontWeight="700">Evexia Life Sciences Pvt. Ltd.</text>
      <text x="57" y="450">Reg. off - 2nd Floor,</text>
      <text x="57" y="468">Laud Mansion, Mumbai - 400 004.</text>
      <text x="57" y="486">E-mail: info@evexialifesciences.com</text>
      <text x="57" y="504">Customer Care No.: +91 865854797</text>
    </g>
    <text x="321" y="464" fontSize="15">USE - Ready product Immune therapy from the Allergic</text>
    <text x="321" y="485" fontSize="15">Expert with method of Indian FDA</text>
    <line x1="46" y1="510" x2="944" y2="510" stroke="#000" strokeWidth="2" />
    <text x="495" y="541" textAnchor="middle" fontSize="22" fontWeight="500">HANDLE WITH CARE</text>
  </svg>;
}

function BottleLabel({ m }) {
  // The same stripped source artwork is used by the retained PDF renderer.
  // Only static branding/panels are rasterized here; names and volume are text.
  const slots = [[0, 0], [365.754, -2.25], [0, 78]];
  return <svg className="label-document__svg" viewBox="0 0 725 156" aria-hidden="true" focusable="false">
    <image href={`${import.meta.env.BASE_URL}images/bottle-label-static.png`} x="0" y="0" width="725" height="156" />
    {slots.map(([x, y], i) => <g key={i} transform={`translate(${x} ${y})`}>
      <text x="104.5" y="25.9" textAnchor="middle" fontSize="5.1">Aqueous Extract {m.extractMl} ml</text>
      {m.allergens.map((name, j) => <text key={j} x="104.5" y={35.5 + j * 5.2} textAnchor="middle" fontSize="4.5">{name}</text>)}
      <text x="328" y="25.5" fontSize="3.5">{m.batchNumber}</text>
      <text x="318" y="69" fontSize="4">{m.orderNumber}</text>
    </g>)}
  </svg>;
}

export default function LabelTemplateDocument({ document }) {
  if (!document || !document.model) return null;
  const { type, model: m, templateId } = document;
  if (type !== 'box' && type !== 'bottle') return <p role="alert">Unsupported label document type.</p>;
  const sample = m.isSample;
  return <div className="label-document" data-template-id={templateId}>
    {sample && <p className="label-document__sample">SAMPLE ONLY - NOT A PATIENT DOCUMENT</p>}
    <div role="img" aria-label={`${type === 'box' ? 'Box' : 'Bottle'} label sample`}>
      {type === 'box' ? <BoxLabel m={m} /> : <BottleLabel m={m} />}
    </div>
    <section className="label-document__sr" aria-label="Label text details">
      {sample && <p>Sample document, not a real patient label.</p>}
      {type === 'box' ? <>
        <p>URGENT. On Reciept Store at 4 to 8 C. Improving Immunity. Evexia Life Sciences. CE mark. Handle upright.</p>
        <p>Double Dilution Dose. Patient Name: {m.patientName}. Doctor Name: {m.doctorName}. Order Date: {m.orderDate}. Order Number: {m.orderNumber}.</p>
        <p>Allergens: {m.allergens.join('; ')}.</p>
        <p>USE - Ready product Immune therapy from the Allergic Expert with method of Indian FDA.</p>
        <p>Evexia Life Sciences Pvt. Ltd. Reg. off - 2nd Floor, Laud Mansion, Mumbai - 400 004. E-mail: info@evexialifesciences.com. Customer Care No.: +91 865854797. HANDLE WITH CARE.</p>
      </> : <>
        <p>Aller&apos;gone. EVEXIA. Allergens: {m.allergens.join('; ')}. Order {m.orderNumber}. Batch {m.batchNumber}. Manufacture and expiry blank; no finished-product date evidence. Retail Lic. No: 291267/68. किरकोळ परवाना क्रः. Batch No. बैच नं. Mfg. Date उत्पादन तिथि. Exp. Date समाप्ति तिथि.</p>
        <p>Warning: To be supplied only against prescription from a physician. Dispensed &amp; Marketed by Evexia. Aqueous Allergen Extract. NOT FOR INJECTION - PNU. Extracts sourced from &amp; Manufactured By: Creative Diagnostics Medicare Pvt Ltd. Mfg. Lic. No: KD 2758A. Shop No 7, G floor, Plot no 604/472, Sea Breeze, Juhugav, Sector 11, Vashi, Dist Thane, Navi Mumbai 400073. At A-698, TTC, MIDC, Mahape, Navi Mumbai 400710. &quot;Shake well before use&quot;. Dosage: As determined by physician | Storage: +4°C to +8°C.</p>
        <ul>{m.vials.map((v) => <li key={v.number}>VIAL {v.number}: Aqueous Extract {m.extractMl} ml; the same saved suborder composition on each label.</li>)}</ul>
      </>}
    </section>
  </div>;
}
