import { type ReactNode, useEffect, useRef } from "react";
import { Icon } from "../chrome";

/**
 * A bottom sheet on the native <dialog>: focus moves in, Escape and the
 * backdrop close it, and focus returns to the opener — the same contract the
 * share dialog already met, now shared by every sheet.
 */
export function Sheet({
  label,
  closeLabel,
  busy = false,
  onClose,
  children,
}: {
  label: string;
  closeLabel: string;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const dialog = ref.current;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === "function") dialog.showModal();
      else dialog.setAttribute("open", "");
    }
    return () => {
      dialog?.close?.();
      opener?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) onClose();
      }}
      // Backdrop click closes; keyboard users already have Escape (onCancel).
      onPointerDown={(event) => {
        if (!busy && event.target === event.currentTarget) onClose();
      }}
    >
      <div className="sheet-body">
        <div className="sheet-head">
          <h2 className="sheet-title display">{label}</h2>
          <button
            type="button"
            className="sheet-close"
            disabled={busy}
            aria-label={closeLabel}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
