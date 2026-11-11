import { useEffect, useState } from 'react';
import { AppShell } from './components/AppShell/AppShell';
import { ConnectionIndicator } from './components/ConnectionIndicator/ConnectionIndicator';
import { ClusterBar } from './workspace/components/ClusterBar';
import { ScreenTabs } from './workspace/components/ScreenTabs';
import { WorkspaceGrid } from './workspace/components/WorkspaceGrid';
import { WorkspaceMenu } from './workspace/components/WorkspaceMenu';
import { readScreenIndex, screenUrl } from './workspace/screenUrl';
import { selectActiveWorkspace, useWorkspaceStore } from './workspace/store';
import styles from './App.module.css';

export function App() {
  const workspace = useWorkspaceStore(selectActiveWorkspace);
  const addScreen = useWorkspaceStore((s) => s.addScreen);
  // Each browser window shows one screen, chosen by `?screen=N`.
  const [screenIndex, setScreenIndex] = useState(readScreenIndex);
  const screen = workspace.screens[screenIndex];
  const fallbackScreen = workspace.screens[0];

  useEffect(() => {
    window.history.replaceState(null, '', screenUrl(screenIndex));
  }, [screenIndex]);

  useEffect(() => {
    const screenLabel = screen ? screen.name : `Screen ${screenIndex + 1}`;
    document.title = `${screenLabel} · ${workspace.name} — Market Workstation`;
  }, [screen, screenIndex, workspace.name]);

  return (
    <AppShell
      toolbar={
        <>
          <WorkspaceMenu />
          <ScreenTabs screens={workspace.screens} currentIndex={screenIndex} onSelect={setScreenIndex} />
        </>
      }
      subheader={<ClusterBar workspace={workspace} screenId={(screen ?? fallbackScreen)?.id ?? ''} />}
      status={
        <>
          <ConnectionIndicator />
          <span>
            {workspace.name} · Screen {screenIndex + 1} of {workspace.screens.length}
          </span>
        </>
      }
    >
      {screen ? (
        <WorkspaceGrid key={`${workspace.id}:${screen.id}`} workspace={workspace} screenId={screen.id} />
      ) : (
        <div className={styles.missingScreen}>
          <p className={styles.missingTitle}>
            “{workspace.name}” has no screen {screenIndex + 1}
          </p>
          <div className={styles.missingActions}>
            <button type="button" onClick={addScreen}>
              Add a screen
            </button>
            <button
              type="button"
              onClick={() => {
                setScreenIndex(0);
              }}
            >
              Show screen 1
            </button>
          </div>
        </div>
      )}
    </AppShell>
  );
}
