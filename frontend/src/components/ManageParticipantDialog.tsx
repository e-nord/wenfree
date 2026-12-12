import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import Dialog from './Dialog';
import LinkField from './LinkField';

interface ManageParticipantDialogProps {
    person: { id: string; display_name: string } | null;
    title: string;
    onClose: () => void;
    /** Resolves to the person's new personal link. */
    onReissue: (id: string) => Promise<string>;
    onRemove: (id: string) => Promise<void>;
}

/** Organizer menu for one person: a new personal link, or removal. */
export default function ManageParticipantDialog({ person, title, onClose, onReissue, onRemove }: ManageParticipantDialogProps) {
    return (
        <Dialog open={person !== null} onClose={onClose} title={person ? person.display_name : ''}>
            {person && <Body person={person} title={title} onClose={onClose} onReissue={onReissue} onRemove={onRemove} />}
        </Dialog>
    );
}

function Body({ person, title, onClose, onReissue, onRemove }: Omit<ManageParticipantDialogProps, 'person'> & { person: { id: string; display_name: string } }) {
    const [link, setLink] = useState<string | null>(null);
    const [confirmRemove, setConfirmRemove] = useState(false);
    const [busy, setBusy] = useState<'link' | 'remove' | null>(null);
    const [error, setError] = useState<string | null>(null);

    const reissue = async () => {
        setBusy('link');
        setError(null);
        try {
            setLink(await onReissue(person.id));
        } catch {
            setError("Couldn't make a new link. Try again.");
        } finally {
            setBusy(null);
        }
    };

    const remove = async () => {
        setBusy('remove');
        setError(null);
        try {
            await onRemove(person.id);
            onClose();
        } catch {
            setError("Couldn't remove them. Try again.");
            setBusy(null);
        }
    };

    const btnQuiet = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full border border-line px-4 text-sm font-semibold hover:bg-surface-2 disabled:opacity-60';

    return (
        <>
            {error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
            <h3 className="mt-4 text-sm font-semibold">Lost their link?</h3>
            {link ? (
                <>
                    <p className="mt-1 text-sm text-muted">
                        Send this to {person.display_name} privately. It lets them mark days as themselves; their old personal link has stopped working.
                    </p>
                    <LinkField label={`New personal link for ${person.display_name}`} url={link} title={title} copyLabel="Copy their link" shareText={null} emphasis="primary" />
                </>
            ) : (
                <>
                    <p className="mt-1 text-sm text-muted">
                        Make a new personal link for them. Their old one stops working, on every device.
                    </p>
                    <button type="button" onClick={reissue} disabled={busy !== null} className={`${btnQuiet} mt-2`}>
                        {busy === 'link' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                        Make a new personal link
                    </button>
                </>
            )}

            <h3 className="mt-5 border-t border-line pt-4 text-sm font-semibold">Remove from calendar</h3>
            {confirmRemove ? (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-sm text-muted">Remove {person.display_name} and their days?</span>
                    <button type="button" onClick={remove} disabled={busy !== null} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-danger px-4 text-sm font-semibold text-paper hover:opacity-90 disabled:opacity-60">
                        {busy === 'remove' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                        Remove
                    </button>
                    <button type="button" onClick={() => setConfirmRemove(false)} className={btnQuiet}>Cancel</button>
                </div>
            ) : (
                <>
                    <p className="mt-1 text-sm text-muted">Deletes their name and days. They can join again while the invite link works.</p>
                    <button type="button" onClick={() => setConfirmRemove(true)} className="mt-2 inline-flex min-h-11 items-center rounded-full px-4 text-sm font-semibold text-danger hover:bg-danger-soft">
                        Remove {person.display_name}
                    </button>
                </>
            )}
        </>
    );
}
