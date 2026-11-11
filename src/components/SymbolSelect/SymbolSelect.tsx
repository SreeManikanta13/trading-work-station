import { SYMBOLS } from '../../market/symbols';
import styles from './SymbolSelect.module.css';

interface SymbolSelectProps {
  value: string;
  onChange: (symbol: string) => void;
  label: string;
  compact?: boolean;
}

export function SymbolSelect({ value, onChange, label, compact = false }: SymbolSelectProps) {
  return (
    <select
      className={`${styles.select} ${compact ? styles.compact : ''}`}
      aria-label={label}
      value={value}
      onChange={(event) => {
        onChange(event.target.value);
      }}
    >
      {SYMBOLS.map((info) => (
        <option key={info.symbol} value={info.symbol}>
          {info.symbol}
        </option>
      ))}
    </select>
  );
}
