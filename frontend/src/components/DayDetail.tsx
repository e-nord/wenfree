import { format } from 'date-fns';
import { CalendarCheck, Star } from 'lucide-react';
import Avatar from './Avatar';
import { fromKey } from '../utils/date';

interface DayDetailProps {
    dateKey: string | null;
    freeIds: string[];
    participants: { id: string; display_name: string }[];
    myId: string | null;
    isMine: boolean;
    editable: boolean;
    onToggle: () => void;
}

/** "Who's free on this day?" panel for the day last tapped or focused. */
export default function DayDetail({ dateKey, freeIds, participants, myId, isMine, editable, onToggle }: DayDetailProps) {
    if (!dateKey) {
        return (
            <section aria-labelledby="day-detail-heading" className="rounded-3xl border border-dashed border-line p-5">
                <h2 id="day-detail-heading" className="flex items-center gap-2 font-display text-lg font-bold">
                    <CalendarCheck size={18} aria-hidden="true" className="text-accent" />
                    Who's free?
                </h2>
                <p className="mt-1 text-sm text-muted">Tap a day to see who can make it.</p>
            </section>
        );
    }

    const total = participants.length;
    const free = new Set(freeIds);
    const freePeople = participants.filter(p => free.has(p.id));
    const notMarked = participants.filter(p => !free.has(p.id));
    const everyone = total >= 2 && freePeople.length >= total;
    const date = fromKey(dateKey);
    const label = (p: { id: string; display_name: string }) =>
        p.id === myId ? `${p.display_name} (you)` : p.display_name;

    return (
        <section
            aria-labelledby="day-detail-heading"
            aria-live="polite"
            className="rounded-3xl border border-line bg-surface p-5"
        >
            <h2 id="day-detail-heading" className="font-display text-lg font-bold leading-tight">
                {format(date, 'EEEE, MMMM d')}
            </h2>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-muted">
                {everyone && (
                    <span data-level="full" className="heat inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold">
                        <Star size={12} aria-hidden="true" className="fill-current" />
                        Everyone's free
                    </span>
                )}
                {!everyone && (total > 0 ? `${freePeople.length} of ${total} free` : 'No one has joined yet')}
            </p>

            {freePeople.length > 0 && (
                <>
                    <h3 className="mt-4 text-sm font-semibold">Free</h3>
                    <ul className="mt-2 flex flex-wrap gap-2">
                        {freePeople.map(p => (
                            <li key={p.id} className="flex items-center gap-1.5 rounded-full bg-surface-2 py-1 pl-1 pr-3 text-sm">
                                <Avatar name={p.display_name} size="sm" />
                                {label(p)}
                            </li>
                        ))}
                    </ul>
                </>
            )}

            {notMarked.length > 0 && freePeople.length > 0 && (
                <>
                    <h3 className="mt-4 text-sm font-semibold text-muted">Haven't marked this day</h3>
                    <p className="mt-1 text-sm text-muted">{notMarked.map(label).join(', ')}</p>
                </>
            )}

            {editable && (
                <button
                    type="button"
                    onClick={onToggle}
                    aria-pressed={isMine}
                    className={
                        isMine
                            ? 'mt-4 min-h-11 w-full rounded-full border border-line px-4 text-sm font-semibold hover:bg-surface-2'
                            : 'mt-4 min-h-11 w-full rounded-full bg-ink px-4 text-sm font-semibold text-paper hover:opacity-90'
                    }
                >
                    {isMine ? "I'm not free this day" : "I'm free this day"}
                </button>
            )}
        </section>
    );
}
