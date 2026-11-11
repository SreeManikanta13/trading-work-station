import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import styles from './DropdownMenu.module.css';

export interface MenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  disabled?: boolean;
  danger?: boolean;
}

export interface MenuSection {
  heading?: string;
  items: MenuItem[];
}

interface DropdownMenuProps {
  /** Accessible name for the trigger button. */
  label: string;
  trigger: ReactNode;
  sections: MenuSection[];
  align?: 'left' | 'right';
  triggerClassName?: string | undefined;
}

const GAP = 4;
const VIEWPORT_MARGIN = 8;

/**
 * Button with a popup menu. The popup is rendered in a portal with fixed positioning, so it is
 * never clipped by a container with `overflow: hidden` (such as a small panel) and stays above
 * neighbouring grid items. It opens below the trigger, or above when there is no room below.
 */
export function DropdownMenu({ label, trigger, sections, align = 'left', triggerClassName }: DropdownMenuProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = triggerRef.current?.getBoundingClientRect();
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      const height = menu.offsetHeight;
      const width = menu.offsetWidth;
      const below = anchor.bottom + GAP;
      const fitsBelow = below + height <= window.innerHeight - VIEWPORT_MARGIN;
      const top = fitsBelow ? below : Math.max(VIEWPORT_MARGIN, anchor.top - GAP - height);
      const rawLeft = align === 'right' ? anchor.right - width : anchor.left;
      const left = Math.min(Math.max(VIEWPORT_MARGIN, rawLeft), window.innerWidth - width - VIEWPORT_MARGIN);
      setPosition({ top, left, maxHeight: window.innerHeight - 2 * VIEWPORT_MARGIN });
    };
    place();
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('resize', place);
    };
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!triggerRef.current?.contains(target) && !menuRef.current?.contains(target)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        triggerRef.current?.focus();
      }
    };
    // Scrolling anything but the menu itself would detach the menu from its trigger: close it.
    const onScroll = (event: Event) => {
      if (!menuRef.current?.contains(event.target as Node)) close();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  return (
    <div className={styles.root}>
      <button
        ref={triggerRef}
        type="button"
        className={triggerClassName ?? styles.trigger}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setPosition({ visibility: 'hidden' });
          setOpen((value) => !value);
        }}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div ref={menuRef} className={styles.menu} style={position} role="menu" aria-label={label}>
            {sections.map((section, sectionIndex) => (
              <div key={section.heading ?? sectionIndex} className={styles.section} role="group">
                {section.heading && <div className={styles.heading}>{section.heading}</div>}
                {section.items.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    className={`${styles.item} ${item.danger ? styles.danger : ''}`}
                    disabled={item.disabled}
                    onClick={() => {
                      setOpen(false);
                      item.onSelect();
                    }}
                  >
                    <span className={styles.icon}>{item.icon}</span>
                    {item.label}
                  </button>
                ))}
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
