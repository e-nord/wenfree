import { useEffect, useRef } from 'react';
import {
    addDays, addMonths, eachDayOfInterval, endOfMonth, endOfWeek, format,
    isSameMonth, startOfMonth, startOfWeek, subMonths,
} from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import DayCell from './DayCell';
import { fromKey, toKey } from '../utils/date';

interface CalendarGridProps {
    month: Date;
    onMonthChange: (month: Date) => void;
    activeKey: string | null;
    onActivate: (key: string) => void;
    mySelections: Set<string>;
    availabilityMap: Record<string, string[]>;
    totalParticipants: number;
    canEdit: boolean;
    onSetDay: (key: string, available: boolean) => void;
    /** Showing one person's days: availabilityMap holds only theirs. */
    focusName?: string | null;
    /** Extra controls under the month header (person picker, banner). */
    toolbar?: React.ReactNode;
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

export default function CalendarGrid({
    month,
    onMonthChange,
    activeKey,
    onActivate,
    mySelections,
    availabilityMap,
    totalParticipants,
    canEdit,
    onSetDay,
    focusName = null,
    toolbar,
}: CalendarGridProps) {
    const todayKey = toKey(new Date());
    const monthStart = startOfMonth(month);
    const monthKey = toKey(monthStart);
    const days = eachDayOfInterval({ start: startOfWeek(monthStart), end: endOfWeek(endOfMonth(monthStart)) });
    const keys = days.map(toKey);

    // Roving tabindex: exactly one day is in the tab order.
    const tabKey =
        activeKey && keys.includes(activeKey) ? activeKey
            : isSameMonth(fromKey(todayKey), monthStart) ? todayKey
                : monthKey;

    const gridRef = useRef<HTMLDivElement>(null);
    const pendingFocus = useRef<string | null>(null);

    useEffect(() => {
        if (!pendingFocus.current) return;
        const el = gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${pendingFocus.current}"]`);
        pendingFocus.current = null;
        el?.focus();
    });

    const isEditable = (key: string) => canEdit && key >= todayKey;

    // Click-and-drag painting for mouse users. Touch keeps native scrolling and
    // uses taps. The first cell decides whether the drag adds or removes.
    const paint = useRef<{ value: boolean; start: string; dragged: boolean } | null>(null);
    const suppressClick = useRef(false);

    useEffect(() => {
        const end = () => {
            if (paint.current?.dragged) suppressClick.current = true;
            paint.current = null;
        };
        window.addEventListener('pointerup', end);
        window.addEventListener('pointercancel', end);
        return () => {
            window.removeEventListener('pointerup', end);
            window.removeEventListener('pointercancel', end);
        };
    }, []);

    const handlePointerDown = (e: React.PointerEvent, key: string) => {
        suppressClick.current = false;
        if (e.pointerType !== 'mouse' || e.button !== 0 || !isEditable(key)) return;
        paint.current = { value: !mySelections.has(key), start: key, dragged: false };
    };

    const handlePointerEnter = (e: React.PointerEvent, key: string) => {
        const p = paint.current;
        if (!p || (e.buttons & 1) === 0) return;
        if (!p.dragged) {
            p.dragged = true;
            onSetDay(p.start, p.value);
        }
        if (isEditable(key)) onSetDay(key, p.value);
        onActivate(key);
    };

    const handleClick = (key: string) => {
        if (suppressClick.current) {
            suppressClick.current = false;
            return;
        }
        onActivate(key);
        if (isEditable(key)) onSetDay(key, !mySelections.has(key));
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        const current = (document.activeElement as HTMLElement | null)?.dataset?.date;
        if (!current) return;
        const deltas: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
        let target: Date | null = null;
        const d = fromKey(current);
        if (e.key in deltas) target = addDays(d, deltas[e.key]);
        else if (e.key === 'Home') target = startOfWeek(d);
        else if (e.key === 'End') target = endOfWeek(d);
        else if (e.key === 'PageUp') target = subMonths(d, 1);
        else if (e.key === 'PageDown') target = addMonths(d, 1);
        if (!target) return;
        e.preventDefault();
        const key = toKey(target);
        if (!isSameMonth(target, monthStart)) onMonthChange(startOfMonth(target));
        pendingFocus.current = key;
        onActivate(key);
    };

    const isCurrentRealMonth = isSameMonth(new Date(), monthStart);

    return (
        <section aria-labelledby="calendar-heading" className="rounded-3xl border border-line bg-surface px-2 py-3 sm:p-5">
            <div className="mb-3 flex items-center gap-2 pl-1 sm:mb-4 sm:pl-0">
                <h2
                    id="calendar-heading"
                    aria-live="polite"
                    className="flex-1 font-display text-xl font-bold tracking-tight sm:text-2xl"
                >
                    {format(monthStart, 'MMMM yyyy')}
                </h2>
                {!isCurrentRealMonth && (
                    <button
                        type="button"
                        onClick={() => onMonthChange(startOfMonth(new Date()))}
                        className="min-h-11 rounded-full px-3 text-sm font-semibold text-accent hover:bg-accent-soft"
                    >
                        Today
                    </button>
                )}
                <button
                    type="button"
                    onClick={() => onMonthChange(subMonths(monthStart, 1))}
                    aria-label="Previous month"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-surface-2"
                >
                    <ChevronLeft size={22} aria-hidden="true" />
                </button>
                <button
                    type="button"
                    onClick={() => onMonthChange(addMonths(monthStart, 1))}
                    aria-label="Next month"
                    className="inline-flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-surface-2"
                >
                    <ChevronRight size={22} aria-hidden="true" />
                </button>
            </div>

            {toolbar && <div className="mb-3 space-y-2 sm:mb-4">{toolbar}</div>}

            <div aria-hidden="true" className="mb-1.5 grid grid-cols-7 gap-1 sm:gap-1.5">
                {WEEKDAYS.map((d, i) => (
                    <div key={i} className="text-center text-xs font-semibold text-muted">
                        {d}
                    </div>
                ))}
            </div>

            <div
                ref={gridRef}
                role="group"
                aria-label={`Days in ${format(monthStart, 'MMMM yyyy')}`}
                onKeyDown={handleKeyDown}
                className="grid grid-cols-7 gap-1 sm:gap-1.5"
            >
                {days.map((day, i) => {
                    const key = keys[i];
                    return (
                        <DayCell
                            key={key}
                            date={day}
                            dateKey={key}
                            isCurrentMonth={isSameMonth(day, monthStart)}
                            isToday={key === todayKey}
                            isPast={key < todayKey}
                            isActive={key === activeKey}
                            isSelectedByMe={mySelections.has(key)}
                            editable={isEditable(key)}
                            freeCount={availabilityMap[key]?.length ?? 0}
                            totalParticipants={totalParticipants}
                            focusName={focusName}
                            tabIndex={key === tabKey ? 0 : -1}
                            onPointerDown={handlePointerDown}
                            onPointerEnter={handlePointerEnter}
                            onClick={handleClick}
                            onFocus={onActivate}
                        />
                    );
                })}
            </div>
        </section>
    );
}
