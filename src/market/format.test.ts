import { formatCompact, formatDecimal, formatFixed, formatPercent } from './format';
import { decimalsFromStep } from './symbols';

describe('formatting', () => {
  it('formats decimal strings without float conversion', () => {
    expect(formatDecimal('97250.10')).toBe('97,250.10');
    expect(formatDecimal('-1234567.000001')).toBe('-1,234,567.000001');
    expect(formatDecimal('0.24531')).toBe('0.24531');
  });

  it('rounds Binance decimal strings to the symbol precision', () => {
    expect(formatFixed('73934.01000000', 2)).toBe('73,934.01');
    expect(formatFixed('1.00000000', 0)).toBe('1');
    expect(formatFixed('not a number', 2)).toBe('—');
  });

  it('formats compact values and percentages', () => {
    expect(formatCompact('2100000000')).toBe('2.10B');
    expect(formatCompact(12_500)).toBe('12.50K');
    expect(formatPercent('1.20')).toBe('+1.20%');
    expect(formatPercent('-0.45')).toBe('-0.45%');
  });

  it('derives decimals from tick and step sizes', () => {
    expect(decimalsFromStep('0.01000000')).toBe(2);
    expect(decimalsFromStep('0.00001000')).toBe(5);
    expect(decimalsFromStep('1.00000000')).toBe(0);
  });
});
