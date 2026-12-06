// Category options only. Never use category names to identify inventory material.
export const isDilutionCategory = (name) => String(name ?? '').replace(/\s+/g, ' ').trim().toLowerCase() === 'dilution';
