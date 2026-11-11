import styles from './PanelMessage.module.css';

interface PanelMessageProps {
  title: string;
  detail?: string | null | undefined;
  tone?: 'neutral' | 'error';
}

/** Centered status message inside a panel body (loading, synchronising, errors). */
export function PanelMessage({ title, detail, tone = 'neutral' }: PanelMessageProps) {
  return (
    <div className={`${styles.message} ${tone === 'error' ? styles.error : ''}`} role="status">
      <span className={styles.title}>{title}</span>
      {detail && <span className={styles.detail}>{detail}</span>}
    </div>
  );
}
