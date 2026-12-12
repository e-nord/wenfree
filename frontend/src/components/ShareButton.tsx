import { useEffect, useRef, useState } from 'react';
import { Check, Link2, Share2 } from 'lucide-react';
import clsx from 'clsx';

interface ShareButtonProps {
    url: string;
    title: string;
    variant?: 'compact' | 'wide';
    /** Secondary when another call to action (joining) should lead. */
    emphasis?: 'primary' | 'secondary';
    /** Button text; defaults to "Copy link". */
    label?: string;
    /** Text for the native share sheet; null hides the share button. */
    shareText?: string | null;
}

type Status = 'idle' | 'copied' | 'failed';

async function copyText(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // fall through to the legacy path
    }
    try {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.style.position = 'fixed';
        el.style.opacity = '0';
        document.body.appendChild(el);
        el.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(el);
        return ok;
    } catch {
        return false;
    }
}

/**
 * Copy-link button with an optional native share sheet (phones). The status
 * text is announced through a polite live region.
 */
export default function ShareButton({
    url, title, variant = 'compact', emphasis = 'primary', label: idleLabel = 'Copy link', shareText,
}: ShareButtonProps) {
    const [status, setStatus] = useState<Status>('idle');
    const timer = useRef<number | undefined>(undefined);
    const text = shareText === undefined ? `When are you free for ${title}?` : shareText;
    const canShare = text !== null && typeof navigator !== 'undefined' && typeof navigator.share === 'function';

    useEffect(() => () => window.clearTimeout(timer.current), []);

    const flash = (next: Status) => {
        setStatus(next);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setStatus('idle'), 2400);
    };

    const handleCopy = async () => flash((await copyText(url)) ? 'copied' : 'failed');

    const handleShare = async () => {
        try {
            await navigator.share({ title, text: text ?? undefined, url });
        } catch {
            // user dismissed the sheet; nothing to do
        }
    };

    const label = status === 'copied' ? 'Link copied' : status === 'failed' ? 'Copy failed' : idleLabel;

    return (
        <div className={clsx('flex items-center gap-2', variant === 'wide' && 'w-full')}>
            <button
                type="button"
                onClick={handleCopy}
                className={clsx(
                    'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors',
                    status === 'copied'
                        ? 'bg-ok text-paper'
                        : emphasis === 'primary'
                            ? 'bg-accent text-accent-ink hover:brightness-110'
                            : 'border border-line bg-surface text-ink hover:bg-surface-2',
                    variant === 'wide' && 'flex-1'
                )}
            >
                {status === 'copied' ? <Check size={18} aria-hidden="true" /> : <Link2 size={18} aria-hidden="true" />}
                <span>{label}</span>
            </button>
            {canShare && (
                <button
                    type="button"
                    onClick={handleShare}
                    aria-label="Share link"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-line bg-surface text-ink transition-colors hover:bg-surface-2"
                >
                    <Share2 size={18} aria-hidden="true" />
                </button>
            )}
            <span className="sr-only" role="status" aria-live="polite">
                {status === 'copied' ? 'Link copied to clipboard' : status === 'failed' ? 'Could not copy the link' : ''}
            </span>
        </div>
    );
}
