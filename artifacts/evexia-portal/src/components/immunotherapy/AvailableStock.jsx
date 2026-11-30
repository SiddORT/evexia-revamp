import { displayQuantity } from '../../services/quantities.js';
import { stockQuantity } from './useOrderMaterialStock.js';

// The saved summary and editor share the usable-quantity projection. Never
// substitute physicalQuantity or synthesize zero for a missing inventory row.
export default function AvailableStock({ stock, materialId }) {
  if (stock?.state === 'loading') return <span className="imm-na">Loading…</span>;
  const quantity = stockQuantity(stock, materialId);
  if (quantity === null) return <span className="imm-na">Unavailable</span>;
  try {
    return <span className="imm-num">{displayQuantity(quantity)} ml</span>;
  } catch {
    return <span className="imm-na">Unavailable</span>;
  }
}
