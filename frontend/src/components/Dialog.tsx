import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';

interface DialogProps {
    open: boolean;
    onClose: () => void;
    title: string;
    children: React.ReactNode;
}

/**
 * Modal built on the native <dialog>: the browser handles focus trapping,
 * Escape and the inert background. Content mounts only while open, so form
 * state inside resets each time.
 */
export default function Dialog({ open, onClose, title, children }: DialogProps) {
    const ref = useRef<HTMLDialogElement>(null);
    const titleId = useId();

    useEffect(() => {
        const d = ref.current;
        if (!d) return;
        if (open && !d.open) d.showModal();
        else if (!open && d.open) d.close();
    }, [open]);

    return (
        <dialog
            ref={ref}
            aria-labelledby={titleId}
            onClose={onClose}
            className="m-auto w-[min(calc(100%-2rem),30rem)] rounded-3xl border border-line bg-surface p-0 text-ink shadow-2xl backdrop:bg-black/50"
        >
            {open && (
                <div className="p-5 sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                        <h2 id={titleId} className="font-display text-xl font-bold leading-tight">{title}</h2>
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Close"
                            className="-mt-1 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2"
                        >
                            <X size={20} aria-hidden="true" />
                        </button>
                    </div>
                    {children}
                </div>
            )}
        </dialog>
    );
}
