import clsx from 'clsx';
import { format } from 'date-fns';
import { Check, Star } from 'lucide-react';
import { heatLevel } from '../utils/heat';

interface DayCellProps {
    date: Date;
    dateKey: string;
    isCurrentMonth: boolean;
    isToday: boolean;
    isPast: boolean;
    isActive: boolean;
    isSelectedByMe: boolean;
    editable: boolean;
    freeCount: number;
    totalParticipants: number;
    /** One person's days only: fill the days they're free, no counts. */
    focusName: string | null;
    tabIndex: number;
    onPointerDown: (e: React.PointerEvent, key: string) => void;
    onPointerEnter: (e: React.PointerEvent, key: string) => void;
    onClick: (key: string) => void;
    onFocus: (key: string) => void;
}

function DayCell({
    date,
    dateKey,
    isCurrentMonth,
    isToday,
    isPast,
    isActive,
    isSelectedByMe,
    editable,
    freeCount,
    totalParticipants,
    focusName,
    tabIndex,
    onPointerDown,
    onPointerEnter,
    onClick,
    onFocus,
}: DayCellProps) {
    const focused = focusName !== null;
    const level = focused ? (freeCount > 0 ? '4' : '0') : heatLevel(freeCount, totalParticipants);
    const everyone = level === 'full';

    const parts = [format(date, 'EEEE, MMMM d')];
    if (isToday) parts.push('today');
    if (focused) parts.push(freeCount > 0 ? `${focusName} is free` : `${focusName} hasn't marked this day`);
    else parts.push(totalParticipants > 0 ? `${freeCount} of ${totalParticipants} free` : 'no one has joined yet');
    if (everyone) parts.push('everyone is free');
    if (isSelectedByMe) parts.push("you're free");
    if (isPast) parts.push('past');

    return (
        <button
            type="button"
            data-date={dateKey}
            data-level={level}
            tabIndex={tabIndex}
            aria-label={parts.join(', ')}
            aria-pressed={editable ? isSelectedByMe : undefined}
            aria-current={isToday ? 'date' : undefined}
            onPointerDown={(e) => onPointerDown(e, dateKey)}
            onPointerEnter={(e) => onPointerEnter(e, dateKey)}
            onClick={() => onClick(dateKey)}
            onFocus={() => onFocus(dateKey)}
            className={clsx(
                'heat group relative flex h-14 min-w-0 flex-col items-start justify-between rounded-xl p-1.5 text-left transition-[transform,box-shadow] sm:h-20 sm:p-2 lg:h-24',
                'touch-manipulation select-none',
                !isCurrentMonth && 'opacity-45',
                isPast && isCurrentMonth && 'opacity-60',
                level === '0' && 'border border-line',
                isSelectedByMe && 'shadow-[inset_0_0_0_2.5px_var(--ink)] anim-pop',
                isActive && 'outline-2 outline-offset-2 outline-accent',
                'active:scale-95'
            )}
        >
            <span
                className={clsx(
                    'flex h-6 items-center justify-center rounded-full font-display text-sm font-semibold tabular-nums sm:min-w-6 sm:px-1 sm:text-base',
                    isToday && 'min-w-6 bg-ink px-1 text-paper'
                )}
            >
                {format(date, 'd')}
            </span>

            {!focused && freeCount > 0 && totalParticipants > 0 && (
                <span aria-hidden="true" className="flex w-full items-center gap-1">
                    {everyone && <Star size={12} className="shrink-0 fill-current" />}
                    <span className="text-[11px] font-semibold leading-none tabular-nums sm:text-xs">
                        {freeCount}
                        <span className="hidden opacity-70 sm:inline">/{totalParticipants}</span>
                    </span>
                    {/* Proportion bar: a second, non-color encoding of how many are free. */}
                    <span className="ml-auto hidden h-1.5 w-full max-w-12 overflow-hidden rounded-full bg-current/20 sm:block">
                        <span
                            className="block h-full rounded-full bg-current"
                            style={{ width: `${Math.round((freeCount / totalParticipants) * 100)}%` }}
                        />
                    </span>
                </span>
            )}

            {isSelectedByMe && (
                <span
                    aria-hidden="true"
                    className="absolute right-0.5 top-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-ink text-paper sm:right-1.5 sm:top-1.5 sm:h-5 sm:w-5"
                >
                    <Check className="h-2.5 w-2.5 sm:h-3 sm:w-3" strokeWidth={3.5} />
                </span>
            )}
        </button>
    );
}

export default DayCell;
