import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { ChevronDown, MoreHorizontal, Users, X } from 'lucide-react';
import Avatar from './Avatar';

type Person = { id: string; display_name: string };

interface PeopleCardProps {
    participants: Person[];
    focusId: string | null;
    myId: string | null;
    onFocus: (id: string | null) => void;
}

const nameOf = (p: Person, myId: string | null) => (p.id === myId ? `${p.display_name} (you)` : p.display_name);

/** Says whose days the calendar is showing, with a way back to everyone. */
export function FocusBanner({ person, myId, count, onClear, onManage }: {
    person: Person; myId: string | null; count: number; onClear: () => void;
    /** Organizer only: open the per-person menu (new link, remove). */
    onManage?: (p: Person) => void;
}) {
    return (
        <div role="status" className="flex items-center gap-2 rounded-2xl bg-accent-soft py-1.5 pl-2 pr-1 text-sm">
            <Avatar name={person.display_name} size="sm" />
            <p className="min-w-0 flex-1 truncate">
                <strong className="font-semibold">{person.id === myId ? 'Your' : `${person.display_name}'s`}</strong> days
                <span className="hidden text-muted sm:inline"> · {count}</span>
            </p>
            {onManage && (
                <button
                    type="button"
                    onClick={() => onManage(person)}
                    aria-label={`Manage ${person.display_name}`}
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted hover:bg-accent/10"
                >
                    <MoreHorizontal size={18} aria-hidden="true" />
                </button>
            )}
            <button
                type="button"
                onClick={onClear}
                className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-full px-3 font-semibold text-accent hover:bg-accent/10"
            >
                <X size={14} aria-hidden="true" />
                Everyone
            </button>
        </div>
    );
}

/** How many people to show before "+N more": about two rows of chips. */
function useCollapsedCount() {
    const query = '(min-width: 640px)';
    const [wide, setWide] = useState(() => window.matchMedia(query).matches);
    useEffect(() => {
        const mq = window.matchMedia(query);
        const on = () => setWide(mq.matches);
        mq.addEventListener('change', on);
        return () => mq.removeEventListener('change', on);
    }, []);
    return wide ? 11 : 5;
}

/**
 * Everyone in the event as wrapping chips, above the calendar. Tapping one
 * shows just their days. Long lists collapse to the first few, with a toggle.
 */
export default function PeopleCard({ participants, focusId, myId, onFocus, dayCounts }: PeopleCardProps & {
    dayCounts: Record<string, number>;
}) {
    const [expanded, setExpanded] = useState(false);
    const collapsed = useCollapsedCount();
    const selectable = participants.length >= 2;
    const long = participants.length > collapsed + 1;
    let shown = long && !expanded ? participants.slice(0, collapsed) : participants;
    // Keep the selected person visible when collapsed.
    const focused = participants.find(p => p.id === focusId);
    if (focused && !shown.includes(focused)) shown = [...shown, focused];
    const hidden = participants.length - shown.length;

    return (
        <section aria-labelledby="people-heading" className="rounded-3xl border border-line bg-surface p-4 sm:p-5">
            <h2 id="people-heading" className="flex flex-wrap items-baseline gap-x-2 font-display text-lg font-bold">
                People
                <span className="text-sm font-semibold text-muted tabular-nums">{participants.length}</span>
                {selectable && <span className="font-sans text-sm font-normal text-muted">Tap a name to see just their days</span>}
            </h2>
            {participants.length === 0 ? (
                <p className="mt-1 text-sm text-muted">No one's here yet. Send the group the link from Invite people.</p>
            ) : (
                <ul role={selectable ? 'group' : undefined} aria-label={selectable ? 'Show days for' : undefined} className="mt-3 flex flex-wrap gap-2">
                    {selectable && (
                        <li>
                            <button
                                type="button"
                                aria-pressed={focusId === null}
                                onClick={() => onFocus(null)}
                                className={clsx(
                                    'inline-flex min-h-10 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold',
                                    focusId === null ? 'border-ink bg-ink text-paper' : 'border-line hover:bg-surface-2'
                                )}
                            >
                                <Users size={16} aria-hidden="true" />
                                Everyone
                            </button>
                        </li>
                    )}
                    {shown.map(p => {
                        const on = p.id === focusId;
                        const n = dayCounts[p.id] ?? 0;
                        return (
                            <li key={p.id} className="min-w-0 max-w-full">
                                <button
                                    type="button"
                                    disabled={!selectable}
                                    aria-pressed={selectable ? on : undefined}
                                    aria-label={`${nameOf(p, myId)}, ${n === 0 ? 'no days yet' : `${n} ${n === 1 ? 'day' : 'days'}`}`}
                                    onClick={() => onFocus(on ? null : p.id)}
                                    className={clsx(
                                        'inline-flex min-h-10 max-w-full items-center gap-1.5 rounded-full border py-1 pl-1 pr-2 text-sm font-medium disabled:cursor-default',
                                        on ? 'border-ink bg-ink text-paper' : 'border-line enabled:hover:bg-surface-2'
                                    )}
                                >
                                    <Avatar name={p.display_name} size="sm" />
                                    <span className="truncate">{nameOf(p, myId)}</span>
                                    <span
                                        aria-hidden="true"
                                        className={clsx(
                                            'rounded-full px-1.5 text-xs font-semibold tabular-nums',
                                            on ? 'bg-paper/20' : n === 0 ? 'text-muted' : 'bg-surface-2 text-muted'
                                        )}
                                    >
                                        {n === 0 ? '–' : n}
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                    {long && (
                        <li>
                            <button
                                type="button"
                                aria-expanded={expanded}
                                onClick={() => setExpanded(e => !e)}
                                className="inline-flex min-h-10 items-center gap-1 rounded-full px-3 text-sm font-semibold text-accent hover:bg-accent-soft"
                            >
                                {expanded ? 'Show fewer' : `+${hidden} more`}
                                <ChevronDown size={16} aria-hidden="true" className={clsx(expanded && 'rotate-180')} />
                            </button>
                        </li>
                    )}
                </ul>
            )}
        </section>
    );
}
