import { useState } from 'react';

// Values stay in the main form. This only asks the participant to associate an
// actual retained source line when extraction could not propose a readable row.
export default function AllergyEvidenceAssociation({ report, rows, disabled, onAssociate }) {
  const [line, setLine] = useState('');
  const [target, setTarget] = useState('');
  const evidence = report.extraction?.evidence || [];
  return <div className="atr-evidence-association">
    <p className="sch-meta">Unreadable or unmatched source row? Attach its provenance to a form item, then enter/correct measurements manually. No values or clinical names are inferred.</p>
    <label className="sch-field">Actual extracted source line
      <select value={line} disabled={disabled} onChange={(e) => setLine(e.target.value)}>
        <option value="">Choose a source page / row</option>
        {evidence.map((ev, i) => <option key={i} value={String(i)}>Page {ev.page}, row {ev.row} · {ev.method}</option>)}
      </select>
    </label>
    {line !== '' && evidence[Number(line)] && <code className="atr-raw">{evidence[Number(line)].text}</code>}
    <label className="sch-field">Form destination
      <select value={target} disabled={disabled} onChange={(e) => setTarget(e.target.value)}>
        <option value="">Choose item or control manually</option>
        <option value="control:histamine">Histamine control</option>
        <option value="control:saline">Saline control</option>
        {rows.map((r, i) => <option key={r.key} value={r.key}>Item {i + 1}: {r.name || 'clinical name unresolved'}{r.template_item_id ? ` · ${r.template_item_id}` : ''}</option>)}
      </select>
    </label>
    <button type="button" className="admin-button admin-button--secondary sch-small" disabled={disabled || line === '' || !target}
      onClick={() => onAssociate(report, target, evidence[Number(line)])}>Attach reviewed source reference only</button>
  </div>;
}
