import { format, parseISO } from 'date-fns';
import { Lock, UserPlus } from 'lucide-react';
import LinkField from './LinkField';

interface ShareCardProps {
    title: string;
    /** The working share link, if this browser has one. */
    shareUrl: string | null;
    /** True when this browser holds a share link that no longer works. */
    stale: boolean;
    joinsLocked: boolean;
    expiresAt: string | null;
}

/** "Invite people": anyone holding the share link can see and re-share it. */
export default function ShareCard({ title, shareUrl, stale, joinsLocked, expiresAt }: ShareCardProps) {
    if (!shareUrl && !stale) return null;
    return (
        <section aria-labelledby="invite-heading" className="rounded-3xl border border-line bg-surface p-5">
            <h2 id="invite-heading" className="flex items-center gap-2 font-display text-lg font-bold">
                <UserPlus size={18} aria-hidden="true" className="text-accent" />
                Invite people
            </h2>
            {shareUrl ? (
                <>
                    <p className="mt-1 text-sm text-muted">
                        Anyone with this link can see the calendar and add their name.
                    </p>
                    <LinkField label="Invite link" url={shareUrl} title={title} />
                    {(joinsLocked || expiresAt) && (
                        <ul className="mt-3 space-y-1 text-sm text-muted">
                            {joinsLocked && (
                                <li className="flex items-center gap-1.5">
                                    <Lock size={14} aria-hidden="true" />
                                    Joining is closed: new people can look but not add their name.
                                </li>
                            )}
                            {expiresAt && <li>This link stops working on {format(parseISO(expiresAt), 'MMMM d, yyyy')}.</li>}
                        </ul>
                    )}
                </>
            ) : (
                <p className="mt-1 text-sm text-muted">
                    The invite link you opened has been replaced or has expired. You can still mark your days;
                    ask the organizer for the new link to invite others.
                </p>
            )}
        </section>
    );
}
