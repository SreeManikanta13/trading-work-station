import { SYMBOLS, findSymbol } from '../../market/symbols';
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
      {/* A workspace (e.g. an imported one) may use a symbol outside the standard list: show it as is. */}
      {!findSymbol(value) && <option value={value}>{value}</option>}
      {SYMBOLS.map((info) => (
        <option key={info.symbol} value={info.symbol}>
          {info.symbol}
        </option>
      ))}
    </select>
  );
}
