// Plain wording shared by the Finished Floor list and its history drawer.
import { formatAllergenConcentration } from './allergenConcentrations.js';

export const STATE_LABELS = {
  available: 'Available',
  expired: 'Expired',
  used: 'Used',
  disposal: 'Waiting for disposal',
  disposed: 'Disposed',
};

export const moneyText = (value) => (value == null ? 'Not recorded' : `INR ${value}`);

export const daysLeftText = (days) => (days <= 0 ? 'Expired' : days === 1 ? '1 day left' : `${days} days left`);

export const allergenText = (allergen) => [allergen.name || 'Name not recorded', formatAllergenConcentration(allergen.concentration)].filter(Boolean).join(' · ');
