import Decimal from 'decimal.js-light';

/** Adds thousands separators to a decimal string without converting it to a float. */
export function formatDecimal(value: string): string {
  const negative = value.startsWith('-');
  const unsigned = negative ? value.slice(1) : value;
  const [integer = '0', fraction] = unsigned.split('.');
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}${grouped}${fraction === undefined ? '' : `.${fraction}`}`;
}

/** Compact notation for large values, e.g. 1.23B, 456.7M. */
export function formatCompact(value: string | number): string {
  const n = Number(value);
  const units: [number, string][] = [
    [1e12, 'T'],
    [1e9, 'B'],
    [1e6, 'M'],
    [1e3, 'K'],
  ];
  for (const [size, suffix] of units) {
    if (Math.abs(n) >= size) return `${(n / size).toFixed(2)}${suffix}`;
  }
  return n.toFixed(2);
}

export function formatPercent(value: string): string {
  return `${value.startsWith('-') ? '' : '+'}${value}%`;
}

export function formatTime(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(11, 19);
}

/** Rounds a decimal string to `decimals` places and adds thousands separators. */
export function formatFixed(value: string, decimals: number): string {
  try {
    return formatDecimal(new Decimal(value).toFixed(decimals));
  } catch {
    return '—';
  }
}
