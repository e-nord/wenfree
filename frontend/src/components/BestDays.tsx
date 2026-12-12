import { format } from 'date-fns';
import { Star } from 'lucide-react';
import clsx from 'clsx';
import { fromKey } from '../utils/date';
import { heatLevel } from '../utils/heat';

interface BestDaysProps {
    days: { key: string; count: number }[];
    totalParticipants: number;
    activeKey: string | null;
    onPick: (key: string) => void;
}

/** The top upcoming days by number of people free, as jump-to buttons. */
export default function BestDays({ days, totalParticipants, activeKey, onPick }: BestDaysProps) {
    return (
        <section aria-labelledby="best-days-heading" className="rounded-3xl border border-line bg-surface p-5">
            <h2 id="best-days-heading" className="font-display text-lg font-bold">Best days so far</h2>
            {days.length === 0 ? (
                <p className="mt-1 text-sm text-muted">
                    No days marked yet. As people tap the days they're free, the best ones show up here.
                </p>
            ) : (
                <ul className="-mx-1 mt-2 flex gap-2 overflow-x-auto p-1 lg:flex-col lg:overflow-visible">
                    {days.map(({ key, count }) => {
                        const level = heatLevel(count, totalParticipants);
                        const d = fromKey(key);
                        return (
                            <li key={key} className="shrink-0">
                                <button
                                    type="button"
                                    onClick={() => onPick(key)}
                                    aria-label={`${format(d, 'EEEE, MMMM d')}: ${count} of ${totalParticipants} free`}
                                    data-level={level}
                                    className={clsx(
                                        'heat flex min-h-11 w-full items-center gap-3 rounded-2xl px-3 py-2 text-left',
                                        level === '0' && 'border border-line',
                                        key === activeKey && 'outline-2 outline-offset-2 outline-accent'
                                    )}
                                >
                                    <span className="flex flex-col leading-tight">
                                        <span className="text-xs font-medium opacity-80">{format(d, 'EEE')}</span>
                                        <span className="font-display text-base font-bold">{format(d, 'MMM d')}</span>
                                    </span>
                                    <span className="ml-auto flex items-center gap-1 text-sm font-semibold tabular-nums">
                                        {level === 'full' && <Star size={14} aria-hidden="true" className="fill-current" />}
                                        {count}/{totalParticipants}
                                    </span>
                                </button>
                            </li>
                        );
                    })}
                </ul>
            )}
        </section>
    );
}
