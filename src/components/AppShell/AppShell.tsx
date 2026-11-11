import { useEffect, useState, type ReactNode } from 'react';
import { Activity, Settings } from 'lucide-react';
import styles from './AppShell.module.css';

interface AppShellProps {
  children: ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <Activity size={18} strokeWidth={2} aria-hidden="true" />
          <span className={styles.brandName}>Market Workstation</span>
        </div>
        <div className={styles.headerActions}>
          <button type="button" className={styles.iconButton} aria-label="Settings" title="Settings">
            <Settings size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      <main className={styles.workspace}>{children}</main>

      <footer className={styles.statusBar}>
        <span className={styles.status}>
          <span className={styles.statusDot} aria-hidden="true" />
          Not connected
        </span>
        <UtcClock />
      </footer>
    </div>
  );
}

function formatUtc(date: Date): string {
  return `${date.toISOString().slice(11, 19)} UTC`;
}

function UtcClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => {
      window.clearInterval(id);
    };
  }, []);

  return (
    <time className={styles.clock} dateTime={now.toISOString()}>
      {formatUtc(now)}
    </time>
  );
}
