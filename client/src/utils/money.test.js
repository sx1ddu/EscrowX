import { describe, it, expect } from 'vitest';
import { formatPaise, parseRupeesToPaise } from './money.js';

describe('Client Money Utilities', () => {
  it('formats paise integers deterministically in INR', () => {
    expect(formatPaise(0)).toBe('₹0.00');
    expect(formatPaise(1050)).toBe('₹10.50');
    expect(formatPaise(12500000)).toMatch(/1,25,000\.00/);
  });

  it('parses decimal rupee strings to exact integer paise without floating-point drift', () => {
    expect(parseRupeesToPaise('19.99')).toBe(1999);
    expect(parseRupeesToPaise('100')).toBe(10000);
    expect(parseRupeesToPaise('0.1')).toBe(10);
    expect(parseRupeesToPaise('')).toBeNull();
    expect(parseRupeesToPaise('-5')).toBeNull();
    expect(parseRupeesToPaise('12.345')).toBeNull();
  });
});
