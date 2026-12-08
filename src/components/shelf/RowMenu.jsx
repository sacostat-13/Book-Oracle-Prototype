// src/components/shelf/RowMenu.jsx — The Books Oracle
// The "more actions" menu on a shelf row. A row shows one visible action
// (design.md: one primary action per row); everything else lives here, so a
// shelf of 12 books shows 12 buttons rather than 36, and Remove is never a red
// button sitting at rest on every row.
//
// Keyboard: Enter/Space opens, arrow keys move, Escape closes and returns focus
// to the trigger, Tab leaves. Closes on an outside click.
import { useEffect, useId, useRef, useState } from 'react';

/**
 * @param {{ label: string, items: { label: string, onSelect: () => void, danger?: boolean }[] }} props
 *        label: accessible name for the trigger ("More actions for Babel")
 */
export default function RowMenu({ label, items }) {
  const [open, setOpen] = useState(false);
  const wrap = useRef(null);
  const trigger = useRef(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => { if (wrap.current && !wrap.current.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', onDown);
    // Focus the first item once the menu is in the DOM.
    wrap.current?.querySelector('[role="menuitem"]')?.focus();
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  if (!items?.length) return null;

  function onMenuKey(e) {
    const entries = [...wrap.current.querySelectorAll('[role="menuitem"]')];
    const i = entries.indexOf(document.activeElement);
    if (e.key === 'Escape') { e.preventDefault(); setOpen(false); trigger.current?.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); entries[(i + 1) % entries.length]?.focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); entries[(i - 1 + entries.length) % entries.length]?.focus(); }
    else if (e.key === 'Tab') setOpen(false);
  }

  return (
    <div className="row-menu" ref={wrap} onClick={(e) => e.stopPropagation()}>
      <button
        ref={trigger}
        type="button"
        className="row-menu__trigger"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {open && (
        <ul className="row-menu__list" role="menu" id={menuId} onKeyDown={onMenuKey}>
          {items.map((it) => (
            <li key={it.label} role="none">
              <button
                type="button"
                role="menuitem"
                className={`row-menu__item${it.danger ? ' row-menu__item--danger' : ''}`}
                onClick={() => { setOpen(false); it.onSelect(); }}
              >
                {it.label}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
