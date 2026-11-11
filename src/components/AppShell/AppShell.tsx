import { useEffect, useState, type ReactNode } from 'react';
import { Activity } from 'lucide-react';
import styles from './AppShell.module.css';

interface AppShellProps {
  /** Controls shown in the header next to the brand. */
  toolbar?: ReactNode;
  /** Optional bar below the header (e.g. clusters). */
  subheader?: ReactNode;
  /** Items shown on the left of the status bar. */
  status?: ReactNode;
  children: ReactNode;
}

export function AppShell({ toolbar, subheader, status, children }: AppShellProps) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <div className={styles.brand}>
          <Activity size={18} strokeWidth={2} aria-hidden="true" />
          <span className={styles.brandName}>Market Workstation</span>
        </div>
        <div className={styles.toolbar}>{toolbar}</div>
      </header>

      {subheader}

      <main className={styles.workspace}>{children}</main>

      <footer className={styles.statusBar}>
        <div className={styles.statusItems}>{status}</div>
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
