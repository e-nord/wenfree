import { MoreHorizontal } from 'lucide-react';
import Avatar from './Avatar';

interface ParticipantListProps {
    participants: { id: string; display_name: string }[];
    dayCounts: Record<string, number>;
    myId: string | null;
    /** Organizer only: open the per-person menu (new link, remove). */
    onManage?: (p: { id: string; display_name: string }) => void;
}

export default function ParticipantList({ participants, dayCounts, myId, onManage }: ParticipantListProps) {
    return (
        <section aria-labelledby="people-heading" className="rounded-3xl border border-line bg-surface p-5">
            <h2 id="people-heading" className="flex items-baseline gap-2 font-display text-lg font-bold">
                People
                <span className="text-sm font-semibold text-muted tabular-nums">{participants.length}</span>
            </h2>
            {participants.length === 0 ? (
                <p className="mt-1 text-sm text-muted">No one's here yet. Send the group the link from Invite people.</p>
            ) : (
                <ul className="mt-3 max-h-80 space-y-2.5 overflow-y-auto">
                    {participants.map(p => {
                        const n = dayCounts[p.id] ?? 0;
                        return (
                            <li key={p.id} className="flex items-center gap-3">
                                <Avatar name={p.display_name} />
                                <span className="min-w-0 flex-1 truncate font-medium">
                                    {p.display_name}
                                    {p.id === myId && <span className="ml-1.5 text-sm font-normal text-muted">(you)</span>}
                                </span>
                                <span className="shrink-0 text-sm text-muted tabular-nums">
                                    {n === 0 ? 'No days yet' : `${n} ${n === 1 ? 'day' : 'days'}`}
                                </span>
                                {onManage && (
                                    <button
                                        type="button"
                                        onClick={() => onManage(p)}
                                        aria-label={`Manage ${p.display_name}`}
                                        className="-my-1 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2"
                                    >
                                        <MoreHorizontal size={18} aria-hidden="true" />
                                    </button>
                                )}
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
