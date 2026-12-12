import { useState } from 'react';
import { startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, format, isSameMonth, isSameDay, addMonths, subMonths } from 'date-fns';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import DayCell from './DayCell';

interface CalendarGridProps {
    mySelections: Set<string>; // 'YYYY-MM-DD'
    availabilityMap: Record<string, string[]>; // 'YYYY-MM-DD' -> list of names
    maxParticipants: number;
    onToggleDay: (date: Date) => void;
}

export default function CalendarGrid({ mySelections, availabilityMap, maxParticipants, onToggleDay }: CalendarGridProps) {
    const [currentDate, setCurrentDate] = useState(new Date());
    const [isPainting, setIsPainting] = useState(false);
    const [paintStart, setPaintStart] = useState<Date | null>(null);

    const monthStart = startOfMonth(currentDate);
    const monthEnd = endOfMonth(monthStart);
    const startDate = startOfWeek(monthStart);
    const endDate = endOfWeek(monthEnd);

    const days = eachDayOfInterval({ start: startDate, end: endDate });
    const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

    // Handle painting logic for click+drag
    const handleMouseDown = (date: Date) => {
        setIsPainting(true);
        setPaintStart(date);
        onToggleDay(date);
    };

    const handleMouseEnter = (date: Date) => {
        if (isPainting && paintStart) {
            if (!isSameDay(date, paintStart)) {
                onToggleDay(date);
                setPaintStart(date); // Update paint start so we don't toggle multiple times in the same drag
            }
        }
    };

    const handleMouseUp = () => {
        setIsPainting(false);
        setPaintStart(null);
    };

    return (
        <div className="w-full select-none glass-panel p-6" onMouseLeave={handleMouseUp} onMouseUp={handleMouseUp}>
            <div className="flex items-center justify-between mb-6">
                <h2 className="text-2xl font-bold text-slate-800 tracking-tight">
                    {format(currentDate, 'MMMM yyyy')}
                </h2>
                <div className="flex gap-2">
                    <button
                        onClick={() => setCurrentDate(subMonths(currentDate, 1))}
                        className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-600"
                    >
                        <ChevronLeft size={20} />
                    </button>
                    <button
                        onClick={() => setCurrentDate(addMonths(currentDate, 1))}
                        className="p-2 hover:bg-slate-100 rounded-full transition-colors text-slate-600"
                    >
                        <ChevronRight size={20} />
                    </button>
                </div>
            </div>

            <div className="grid grid-cols-7 gap-1 mb-2">
                {weekDays.map(day => (
                    <div key={day} className="text-center text-sm font-semibold text-slate-400 capitalize pb-2">
                        {day}
                    </div>
                ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
                {days.map(day => {
                    const dateStr = format(day, 'yyyy-MM-dd');
                    return (
                        <DayCell
                            key={dateStr}
                            date={day}
                            isCurrentMonth={isSameMonth(day, monthStart)}
                            isSelectedByMe={mySelections.has(dateStr)}
                            participantNames={availabilityMap[dateStr] || []}
                            maxParticipants={maxParticipants}
                            onMouseDown={handleMouseDown}
                            onMouseEnter={handleMouseEnter}
                            onMouseUp={handleMouseUp}
                        />
                    );
                })}
            </div>
        </div>
    );
}
