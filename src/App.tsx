import { LayoutGrid } from 'lucide-react';
import { AppShell } from './components/AppShell/AppShell';
import styles from './App.module.css';

export function App() {
  return (
    <AppShell>
      <div className={styles.emptyWorkspace}>
        <LayoutGrid size={28} strokeWidth={1.5} aria-hidden="true" />
        <p className={styles.emptyTitle}>Workspace is empty</p>
        <p className={styles.emptyHint}>Market panels will appear here.</p>
      </div>
    </AppShell>
  );
}
