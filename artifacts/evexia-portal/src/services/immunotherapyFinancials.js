export const FINANCIAL_FIELDS = [
  ['taxableAmount', 'Taxable amount', 'Confirmed taxable base used for Total Sales; do not infer it from MRP.'],
  ['preDiscountAmount', 'Pre-discount order amount', 'Order amount before GST and discount.'],
  ['gstAmount', 'GST amount', 'Confirmed GST in INR, not a percentage or a current-policy estimate.'],
  ['discountAmount', 'Discount amount', 'Confirmed order discount in INR. Enter 0 only when confirmed.'],
  ['finalPayable', 'Final payable', 'Must equal the existing order payable; this entry does not change it.'],
];

export function breakdownError(value, total) {
  if (!value) return '';
  const amounts = FINANCIAL_FIELDS.map(([field]) => {
    const text = value[field];
    if (typeof text !== 'string' || !/^\d{1,10}(?:\.\d{1,2})?$/.test(text)) return null;
    const [whole, fraction = ''] = text.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  });
  if (amounts.some((amount) => amount === null || amount > 10000000000n)) {
    return 'Complete all five INR amounts, with up to two decimals and at most ₹10 crore each. Blank is unknown; enter 0 only when confirmed.';
  }
  const [, base, gst, discount, final] = amounts;
  return total === null || base + gst - discount !== final || final !== total
    ? 'Pre-discount amount + GST − discount and final payable must equal the order payable. This breakdown will not change the payable.'
    : '';
}
