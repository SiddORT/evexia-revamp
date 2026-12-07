import { draftRankings, parsedFindings } from './allergyResults.js';

const value = (v) => v == null || v === '' ? 'Missing' : v;
export function RuleNote() {
  return <p className="sch-meta">Exact rule: positive Histamine Wheal x → x−1, x−2 or x−3 only. Not a diagnosis, severity scale or treatment advice.</p>;
}

export default function AllergyFindings({ results, revision, proposals }) {
  const parsed = proposals !== undefined;
  const finding = parsed ? parsedFindings(proposals) : {
    calculable: draftRankings(results?.histamine?.wheal, []).calculable,
    rows: results?.ranked_rows || [],
  };
  const matches = finding.rows.filter((r) => r.rule_match === true);
  const table = (rows, label) => <div className="atr-table-scroll" role="region" aria-label={label} tabIndex={0}>
    <table className="atr-table"><thead><tr><th scope="col">Allergen</th><th scope="col">Wheal</th><th scope="col">Erythema</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{r.name}</td><td>{value(r.wheal)}</td><td>{value(r.erythema)}</td></tr>)}</tbody>
    </table></div>;
  return <section className="atr-findings" aria-label={parsed ? 'Unreviewed parsed findings' : `Saved revision ${revision} findings`}>
    <h3>{parsed ? 'Parsed findings · unreviewed, not saved' : `Rule matches · saved revision ${revision}`}</h3>
    <RuleNote />
    {parsed && <p className="sch-meta">Suggestions only. Unique supported matches populate blank draft inputs after parsing. Check the source, resolve remaining mappings, then review and save.</p>}
    {!finding.calculable ? <p className="sch-note" role="status">Unable to calculate — Histamine Wheal is missing, zero or unresolved.</p>
      : matches.length ? table(matches, parsed ? 'Unreviewed exact rule matches, highest Wheal first' : `Saved revision ${revision} exact rule matches, highest Wheal first`)
        : <p className="sch-meta">No exact rule matches.</p>}
    {parsed && finding.controls.length > 0 && <div className="atr-controls">{finding.controls.map((c) => <p key={c.name}>{c.name}: Wheal {value(c.wheal)} · Erythema {value(c.erythema)}</p>)}</div>}
    {parsed && finding.unresolved > 0 && <p className="sch-note">{finding.unresolved} unresolved or duplicate {finding.unresolved === 1 ? 'entry excluded' : 'entries excluded'}. Correct or associate these in the suggestions/source details.</p>}
    <details className="atr-evidence"><summary>All results ({finding.rows.length})</summary>
      {finding.rows.length ? table(finding.rows, parsed ? 'Readable unreviewed extracted results' : `All saved revision ${revision} results`) : <p>No readable allergen results.</p>}
    </details>
  </section>;
}
