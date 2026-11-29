import { money } from '../../services/serverImmunotherapy.js';
import { MR_GROUPING_POLICY } from '../../services/immunotherapyGrouping.js';
import ClinicalAssignment from './ClinicalAssignment.jsx';
import MaterialPricingEvidence from './MaterialPricingEvidence.jsx';

// Presentation only: saved evidence stays distinct from the editable draft.
export default function AdminEditorHistory({ order, groups, canonical, legacy }) {
  return <details className="imm-edit-history">
    <summary>Pricing, material and clinical history</summary>
    <MaterialPricingEvidence order={order} mr={false} />
    <p className="imm-hint">Pricing basis: {legacy ? 'Legacy bottle MRP' : canonical ? 'Suborder MRP' : 'Allergen rates'}.
      {' '}Each SUB MRP is counted once. Extract and dilution are independent ml entries, not calculated recipes, and may remain blank in a draft.
      {' '}No tax, payment, invoice or stock movement is inferred from the displayed total.</p>
    {groups.some((g) => g.compositionPolicy === MR_GROUPING_POLICY) && <p className="imm-hint">
      Saved MR grouping: up to three Mix allergens from one category; No Mix stays alone. Existing children retain their placement basis, even if masters change. Edits never repack or renumber saved SUBs.
    </p>}
    {groups.some((g) => g.items.some((i) => i.clinicalAssignment)) && <section>
      <h3>Placement assignment evidence</h3>
      <ul>{groups.flatMap((g) => g.items.map((item, index) => item.clinicalAssignment ? <li key={`${g.id}-${index}`}>
        <strong>{g.id} / {item.allergen?.name || 'Not recorded'}</strong>
        <ClinicalAssignment item={item} />
      </li> : null))}</ul>
    </section>}
    {order.historicalGroups?.length > 0 && <section>
      <h3>Original grouping (read-only)</h3>
      <p>Original pricing basis: {order.historicalPricingBasis || 'Not recorded'}.
        {' '}Original total: {money(order.historicalTotalMinor == null ? null : BigInt(order.historicalTotalMinor))}.</p>
      {order.historicalGroups.map((group) => <div key={group.id}>
        <h3>Original group {group.id}</h3>
        <p>Original bottle MRP: {group.mrp ?? 'Not recorded'}</p>
        <ul>{group.items.map((item, index) => <li key={index}>
          {item.suborderId || 'Not assigned'} — {item.allergen?.name || 'Not recorded'};
          {' '}original result {item.result ?? 'Not recorded'} mm; original rate INR {item.rate ?? 'Not recorded'}
        </li>)}</ul>
      </div>)}
    </section>}
  </details>;
}
