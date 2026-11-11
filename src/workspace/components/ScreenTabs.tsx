import { useState } from 'react';
import { ExternalLink, Plus } from 'lucide-react';
import { DropdownMenu } from '../../components/DropdownMenu/DropdownMenu';
import { RenameInput } from '../../components/RenameInput/RenameInput';
import type { Screen } from '../schema';
import { screenUrl } from '../screenUrl';
import { useWorkspaceStore } from '../store';
import styles from './ScreenTabs.module.css';

interface ScreenTabsProps {
  screens: Screen[];
  /** Index of the screen shown in this browser window. */
  currentIndex: number;
  onSelect: (index: number) => void;
}

/**
 * Tabs for the screens of the active workspace. Each browser window shows one screen;
 * a screen can be opened in its own window and dragged to another monitor.
 */
export function ScreenTabs({ screens, currentIndex, onSelect }: ScreenTabsProps) {
  const addScreen = useWorkspaceStore((s) => s.addScreen);
  const renameScreen = useWorkspaceStore((s) => s.renameScreen);
  const [renamingId, setRenamingId] = useState<string | null>(null);

  return (
    <div className={styles.root}>
      <div className={styles.tabs} role="tablist" aria-label="Screens">
        {screens.map((screen, index) =>
          renamingId === screen.id ? (
            <RenameInput
              key={screen.id}
              label="Screen name"
              initialValue={screen.name}
              onCommit={(name) => {
                renameScreen(screen.id, name);
                setRenamingId(null);
              }}
              onCancel={() => {
                setRenamingId(null);
              }}
            />
          ) : (
            <button
              key={screen.id}
              type="button"
              role="tab"
              aria-selected={index === currentIndex}
              className={styles.tab}
              title="Double-click or press F2 to rename"
              aria-keyshortcuts="F2"
              onClick={() => {
                onSelect(index);
              }}
              onKeyDown={(event) => {
                if (event.key === 'F2') {
                  event.preventDefault();
                  setRenamingId(screen.id);
                }
              }}
              onDoubleClick={() => {
                setRenamingId(screen.id);
              }}
            >
              <span className={styles.index}>{index + 1}</span>
              {screen.name}
            </button>
          ),
        )}
      </div>
      <button type="button" className={styles.iconButton} aria-label="Add screen" title="Add screen" onClick={addScreen}>
        <Plus size={14} />
      </button>
      <DropdownMenu
        label="Open screen in new window"
        trigger={<ExternalLink size={13} />}
        triggerClassName={styles.iconButton}
        sections={[
          {
            heading: 'Open in new window',
            items: screens.map((screen, index) => ({
              label: `${index + 1}. ${screen.name}`,
              onSelect: () => {
                window.open(screenUrl(index), `market-workstation-screen-${index + 1}`);
              },
            })),
          },
        ]}
      />
    </div>
  );
}
