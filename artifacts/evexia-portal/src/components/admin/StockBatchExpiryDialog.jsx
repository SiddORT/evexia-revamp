import { useMemo } from 'react';
import Dialog from './Dialog.jsx';
import { useAdminDateFormatters } from './adminPreferences.js';
import { remainingBatchExpiries } from '../../services/stockLotPresentation.js';

export default function StockBatchExpiryDialog({ row, onClose, returnFocusRef }) {
  const { date: displayDate } = useAdminDateFormatters();
  const batches = useMemo(() => remainingBatchExpiries(row?.physicalLots), [row?.physicalLots]);
  const productLabel = [row?.name, row?.concentration].filter(Boolean).join(' · ');

  return (
    <Dialog
      className="stock-batch-expiry-dialog"
      eyebrow={row?.itemKind === 'combo' ? 'Assembled combo' : 'Allergen'}
      title="Batch expiry"
      description={productLabel || undefined}
      onClose={onClose}
      returnFocusRef={returnFocusRef}
      footer={
        <button type="button" className="admin-button" onClick={onClose} data-testid="button-close-batch-expiry">
          Close
        </button>
      }
    >
      {batches.length ? (
        <div className="stock-batch-expiry__scroll" role="region" aria-label="Remaining batches" tabIndex={0}>
          <table className="stock-batch-expiry__table" data-testid="table-batch-expiry">
            <thead>
              <tr>
                <th scope="col">Batch number</th>
                <th scope="col">Expiry date</th>
                <th scope="col">Remaining quantity</th>
              </tr>
            </thead>
            <tbody>
              {batches.map((group) => {
                const { lot } = group;
                const batchLabel = lot.batchNo || (lot.source === 'opening' ? 'Opening stock lot' : 'Batch unavailable');
                const unit = lot.unit || row?.unit || '';
                const quantityLabel = group.complete && unit ? `${group.quantity} ${unit}` : group.quantity;
                return (
                  <tr key={group.key} data-testid={`row-batch-expiry-${group.key}`}>
                    <td>{batchLabel}</td>
                    <td className={lot.expiryDate ? undefined : 'stock-batch-expiry__undated'}>
                      {lot.expiryDate ? displayDate(lot.expiryDate) : 'No saved expiry'}
                    </td>
                    <td className="inv-mono">{quantityLabel}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="admin-empty" role="status">
          <strong>No remaining physical batches</strong>
        </div>
      )}
    </Dialog>
  );
}
