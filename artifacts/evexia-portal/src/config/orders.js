// Order destinations have independent persistence and authorization boundaries.
// A saved order does not imply payment, clinical work or fulfilment.
export const ORDER_DESTINATIONS = [
  { slug: 'immunotherapy', label: 'Immunotherapy' },
  { slug: 'kits-consumables', label: 'Kits & Consumables', keywords: 'kits consumables lancets applicators', description: 'Covers kits, lancets and applicators.' },
  { slug: 'spt', label: 'SPT' },
  { slug: 'lupin', label: 'Lupin' },
];
