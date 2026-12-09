const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatPaise(paise) {
  const num = Number(paise);
  if (!Number.isFinite(num)) return '₹0.00';
  return inrFormatter.format(num / 100);
}

/**
 * Parse a user-typed rupee string WITHOUT floating point:
 * '1,234.5' -> 123450, '0.1' -> 10. Returns null if invalid.
 */
export function parseRupeesToPaise(input) {
  if (input === null || input === undefined) return null;
  const s = String(input).replace(/,/g, '').trim();
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(s);
  if (!m) return null;
  const paise = Number(m[1]) * 100 + Number((m[2] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise <= 0) return null;
  return paise;
}
