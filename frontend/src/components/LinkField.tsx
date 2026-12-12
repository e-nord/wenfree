import { useId } from 'react';
import ShareButton from './ShareButton';

interface LinkFieldProps {
    label: string;
    url: string;
    title: string;
    copyLabel?: string;
    /** Text for the native share sheet; null hides it (private links). */
    shareText?: string | null;
    emphasis?: 'primary' | 'secondary';
}

/** A link shown in full (read-only, selects on focus) with a copy button. */
export default function LinkField({ label, url, title, copyLabel, shareText, emphasis = 'secondary' }: LinkFieldProps) {
    const id = useId();
    return (
        <div className="mt-3">
            <label htmlFor={id} className="sr-only">{label}</label>
            <input
                id={id}
                type="text"
                readOnly
                value={url}
                onFocus={e => e.currentTarget.select()}
                spellCheck={false}
                className="min-h-11 w-full truncate rounded-2xl border border-line bg-surface-2 px-3 font-mono text-xs text-ink"
            />
            <div className="mt-2">
                <ShareButton url={url} title={title} variant="wide" emphasis={emphasis} label={copyLabel} shareText={shareText} />
            </div>
        </div>
    );
}
