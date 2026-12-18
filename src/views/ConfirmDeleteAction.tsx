import { useState } from 'react';
import { Trash2 } from 'lucide-react';

export interface ConfirmDeleteActionProps {
  itemName: string;
  isDeleting?: boolean;
  onConfirm: () => Promise<void> | void;
}

/**
 * Two-step inline delete confirmation button to prevent accidental removal
 * of local projects, exports, or custom presets.
 */
export function ConfirmDeleteAction({
  itemName,
  isDeleting = false,
  onConfirm,
}: ConfirmDeleteActionProps) {
  const [confirming, setConfirming] = useState(false);

  if (!confirming) {
    return (
      <button
        type="button"
        disabled={isDeleting}
        aria-label={`Delete ${itemName}`}
        onClick={() => setConfirming(true)}
        className="inline-flex items-center gap-1.5 rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#050811]/70 px-3 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:border-red-400/50 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-45"
      >
        <Trash2 className="h-3.5 w-3.5" />
        <span>Delete</span>
      </button>
    );
  }

  return (
    <div className="inline-flex items-center gap-1.5">
      <button
        type="button"
        disabled={isDeleting}
        aria-label={`Confirm delete ${itemName}`}
        onClick={async () => {
          await onConfirm();
          setConfirming(false);
        }}
        className="rounded-xl border border-red-400/60 bg-red-500/20 px-2.5 py-1.5 text-xs font-semibold text-red-200 transition hover:bg-red-500/30 disabled:cursor-not-allowed disabled:opacity-45"
      >
        Confirm
      </button>
      <button
        type="button"
        disabled={isDeleting}
        aria-label="Cancel delete"
        onClick={() => setConfirming(false)}
        className="rounded-xl border border-[rgba(56,189,248,0.14)] bg-[#050811]/70 px-2.5 py-1.5 text-xs font-medium text-[#94A3B8] transition hover:text-[#F1F5F9] disabled:cursor-not-allowed disabled:opacity-45"
      >
        Cancel
      </button>
    </div>
  );
}
