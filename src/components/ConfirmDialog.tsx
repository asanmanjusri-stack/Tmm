import { AlertTriangle } from 'lucide-react';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-lg border border-[#2B3A30] bg-[#0F1411] p-6">
        <div className="flex items-start gap-3">
          <div
            className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md border ${
              destructive
                ? 'border-[#F43F5E]/40 bg-[#F43F5E]/10 text-[#F43F5E]'
                : 'border-[#22E574]/30 bg-[#22E574]/10 text-[#22E574]'
            }`}
          >
            <AlertTriangle className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <h3 id="confirm-dialog-title" className="text-base font-semibold text-[#E6EDE8]">
              {title}
            </h3>
            <p className="mt-1.5 text-sm leading-relaxed text-[#8A9B90]">{description}</p>
          </div>
        </div>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="rounded-md border border-[#2B3A30] bg-transparent px-4 py-2 text-sm font-medium text-[#E6EDE8] transition-colors hover:bg-[#19221C] disabled:opacity-50"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`rounded-md px-4 py-2 text-sm font-semibold transition-colors disabled:opacity-50 ${
              destructive
                ? 'bg-[#F43F5E] text-white hover:bg-[#E11D48]'
                : 'bg-[#22E574] text-[#050A07] hover:bg-[#1BD167]'
            }`}
          >
            {loading ? 'Processing…' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
