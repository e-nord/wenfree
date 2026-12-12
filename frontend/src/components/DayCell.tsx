import clsx from 'clsx';
import { format } from 'date-fns';
import { getColorClass, getInitials } from '../utils/userColors';

interface DayCellProps {
    date: Date;
    isCurrentMonth: boolean;
    isSelectedByMe: boolean;
    participantNames: string[];
    maxParticipants: number;
    onMouseEnter: (date: Date) => void;
    onMouseDown: (date: Date) => void;
    onMouseUp: () => void;
}
export default function DayCell({
    date,
    isCurrentMonth,
    isSelectedByMe,
    participantNames,
    maxParticipants,
    onMouseEnter,
    onMouseDown,
    onMouseUp
}: DayCellProps) {
    const totalAvailable = participantNames.length;
    const intensity = maxParticipants === 0 ? 0 : totalAvailable / maxParticipants;

    let bgClass = "bg-white";
    let textClass = "text-slate-700";

    if (intensity > 0) {
        if (intensity <= 0.2) bgClass = "bg-brand-50";
        else if (intensity <= 0.4) bgClass = "bg-brand-100";
        else if (intensity <= 0.6) bgClass = "bg-brand-200";
        else if (intensity <= 0.8) bgClass = "bg-brand-300";
        else if (intensity < 1) bgClass = "bg-brand-400";
        else {
            bgClass = "bg-brand-500 text-white";
            textClass = "text-white";
        }
    }

    const displayedParticipants = participantNames.slice(0, 4);
    const remainingCount = participantNames.length - displayedParticipants.length;

    return (
        <div
            onMouseDown={() => onMouseDown(date)}
            onMouseEnter={() => onMouseEnter(date)}
            onMouseUp={onMouseUp}
            title={participantNames.length > 0 ? participantNames.join(', ') : undefined}
            className={clsx(
                "relative w-full h-24 sm:h-28 flex flex-col items-center p-2 pt-3 transition-all outline-none cursor-pointer select-none",
                isCurrentMonth ? "opacity-100" : "opacity-30",
                isSelectedByMe ? "ring-2 ring-brand-500 ring-inset shadow-sm scale-[0.982]" : "border border-slate-200/60 hover:border-brand-300",
                bgClass,
                "rounded-xl mx-0.5 my-0.5 hover:shadow-md hover:z-10"
            )}
        >
            <span className={clsx("text-sm font-bold mb-1", isSelectedByMe ? "text-brand-700" : textClass)}>
                {format(date, 'd')}
            </span>

            {/* Avatars Grid */}
            <div className="flex flex-wrap items-center justify-center gap-1 mt-auto w-full">
                {displayedParticipants.map((name, i) => (
                    <div
                        key={`${name}-${i}`}
                        className={clsx(
                            "w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white border-2 border-white shadow-sm shrink-0",
                            getColorClass(name)
                        )}
                    >
                        {getInitials(name)}
                    </div>
                ))}
                {remainingCount > 0 && (
                    <div className="w-6 h-6 rounded-full bg-slate-200 flex items-center justify-center text-[10px] font-bold text-slate-600 border-2 border-white shadow-sm shrink-0">
                        +{remainingCount}
                    </div>
                )}
            </div>

            {isSelectedByMe && (
                <div className="absolute top-2 right-2 w-2 h-2 rounded-full bg-brand-500 shadow-sm ring-1 ring-white" />
            )}
        </div>
    );
}
