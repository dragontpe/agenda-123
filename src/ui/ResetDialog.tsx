import { useEffect } from 'react';

interface Props {
  onReseedSamples: () => void;
  onEmpty: () => void;
  onClose: () => void;
}

export function ResetDialog({ onReseedSamples, onEmpty, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="picker-backdrop" onClick={onClose}>
      <div
        className="reset-modal"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Reset data"
      >
        <header className="picker-header">
          <span className="picker-item-text">RESET — WIPE ALL DATA?</span>
          <button className="picker-close" onClick={onClose} aria-label="Close">
            ×
          </button>
        </header>

        <div className="reset-body">
          <p className="reset-warning">
            THIS DELETES ALL ITEMS, ASSIGNMENTS, USER CATEGORIES, AND VIEWS.
          </p>

          <button className="reset-choice" onClick={onReseedSamples}>
            <span className="reset-choice-title">RESET TO SAMPLE DATA</span>
            <span className="reset-choice-hint">
              Restore the starter categories and four views (Inbox, Calls,
              People, Priority). Use when you want a clean demo.
            </span>
          </button>

          <button
            className="reset-choice reset-choice-empty"
            onClick={onEmpty}
          >
            <span className="reset-choice-title">START EMPTY</span>
            <span className="reset-choice-hint">
              No sample data. You'll build your own categories and views from
              scratch. MAIN and the built-in system categories stay.
            </span>
          </button>

          <button className="reset-choice reset-choice-cancel" onClick={onClose}>
            <span className="reset-choice-title">CANCEL</span>
          </button>
        </div>
      </div>
    </div>
  );
}
