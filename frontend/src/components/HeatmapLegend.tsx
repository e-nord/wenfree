import { Check, Star } from 'lucide-react';

interface HeatmapLegendProps {
    totalParticipants: number;
    showMine: boolean;
    /** Showing one person's days: a single swatch with this label instead of the ramp. */
    focusLabel?: string | null;
}

const STEPS = ['0', '1', '2', '3', '4'] as const;

export default function HeatmapLegend({ totalParticipants, showMine, focusLabel = null }: HeatmapLegendProps) {
    if (focusLabel) {
        return (
            <div className="flex items-center gap-1.5 px-1 text-xs text-muted">
                <span aria-hidden="true" data-level="4" className="heat h-3.5 w-4 rounded-[4px]" />
                <span>{focusLabel}</span>
            </div>
        );
    }
    return (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 px-1 text-xs text-muted">
            <div className="flex items-center gap-2">
                <span>Fewer free</span>
                <span aria-hidden="true" className="flex gap-0.5">
                    {STEPS.map(l => (
                        <span key={l} data-level={l} className="heat h-3.5 w-4 rounded-[4px] border border-line" />
                    ))}
                </span>
                <span>More</span>
            </div>
            {totalParticipants >= 2 && (
                <div className="flex items-center gap-1.5">
                    <span
                        aria-hidden="true"
                        data-level="full"
                        className="heat flex h-4 w-5 items-center justify-center rounded-[4px]"
                    >
                        <Star size={10} className="fill-current" />
                    </span>
                    <span>All {totalParticipants} free</span>
                </div>
            )}
            {showMine && (
                <div className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="flex h-4 w-4 items-center justify-center rounded-full bg-ink text-paper">
                        <Check size={10} strokeWidth={3.5} />
                    </span>
                    <span>You're free</span>
                </div>
            )}
        </div>
    );
}
