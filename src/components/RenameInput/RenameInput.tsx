import { useState, type KeyboardEvent } from 'react';
import styles from './RenameInput.module.css';

interface RenameInputProps {
  initialValue: string;
  label: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
  className?: string | undefined;
}

/** Inline text input that commits on Enter or blur and cancels on Escape. */
export function RenameInput({ initialValue, label, onCommit, onCancel, className }: RenameInputProps) {
  const [value, setValue] = useState(initialValue);

  const commit = () => {
    const trimmed = value.trim();
    if (trimmed && trimmed !== initialValue) onCommit(trimmed);
    else onCancel();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') onCancel();
  };

  return (
    <input
      className={`${styles.input} ${className ?? ''}`}
      aria-label={label}
      value={value}
      maxLength={60}
      autoFocus
      onFocus={(event) => {
        event.currentTarget.select();
      }}
      onChange={(event) => {
        setValue(event.target.value);
      }}
      onKeyDown={onKeyDown}
      onBlur={commit}
    />
  );
}
