import { useState } from 'react';
import { ChevronDown, KeyRound } from 'lucide-react';
import Dialog from './Dialog';
import LinkField from './LinkField';

interface PersonalLinkCardProps {
    name: string;
    url: string;
    title: string;
    onLeave: () => Promise<void>;
}

/** "Use on another device": the participant's own link, plus leaving. */
export default function PersonalLinkCard({ name, url, title, onLeave }: PersonalLinkCardProps) {
    const [confirmLeave, setConfirmLeave] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const leave = async () => {
        setLeaving(true);
        setError(null);
        try {
            await onLeave();
            setConfirmLeave(false);
        } catch {
            setError("Couldn't remove you. Try again in a moment.");
        } finally {
            setLeaving(false);
        }
    };

    return (
        <section aria-labelledby="personal-heading" className="rounded-3xl border border-line bg-surface p-5">
            <h2 id="personal-heading" className="flex items-center gap-2 font-display text-lg font-bold">
                <KeyRound size={18} aria-hidden="true" className="text-accent" />
                Use on another device
            </h2>
            <details className="group">
                <summary className="-mx-2 mt-1 flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-2xl px-2 text-sm font-semibold text-accent hover:bg-surface-2 [&::-webkit-details-marker]:hidden">
                    Show my personal link
                    <ChevronDown size={16} aria-hidden="true" className="transition-transform group-open:rotate-180" />
                </summary>
                <p className="mt-2 text-sm text-muted">
                    Open your personal link on another phone or computer to mark days as <strong className="font-semibold text-ink">{name}</strong> there.
                </p>
                <p className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                    Keep it to yourself: anyone with this link can change your days.
                </p>
                <LinkField label="Your personal link" url={url} title={title} copyLabel="Copy my personal link" shareText={null} />
                <button
                    type="button"
                    onClick={() => setConfirmLeave(true)}
                    className="mt-4 min-h-11 rounded-full px-3 text-sm font-semibold text-muted underline-offset-2 hover:bg-surface-2 hover:underline"
                >
                    Leave this calendar
                </button>
            </details>

            <Dialog open={confirmLeave} onClose={() => setConfirmLeave(false)} title="Leave this calendar?">
                <p className="mt-2 text-sm text-muted">
                    Your name and all the days you marked are removed. You can add your name again later with the invite link.
                </p>
                {error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={() => setConfirmLeave(false)} className="min-h-11 rounded-full border border-line px-5 font-semibold hover:bg-surface-2">
                        Cancel
                    </button>
                    <button type="button" onClick={leave} disabled={leaving} className="min-h-11 rounded-full bg-danger px-5 font-semibold text-paper hover:opacity-90 disabled:opacity-60">
                        {leaving ? 'Leaving' : 'Leave'}
                    </button>
                </div>
            </Dialog>
        </section>
    );
}
