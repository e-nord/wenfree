import { Users } from 'lucide-react';
import clsx from 'clsx';
import { getColorClass, getInitials } from '../utils/userColors';

interface ParticipantListProps {
    participants: { id: string; display_name: string }[];
}

export default function ParticipantList({ participants }: ParticipantListProps) {
    return (
        <div className="glass-panel p-6">
            <div className="flex items-center justify-between mb-4">
                <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                    <Users size={18} className="text-brand-500" />
                    Who's going
                </h3>
                <span className="bg-brand-100 text-brand-700 text-xs font-bold px-2 py-1 rounded-full">
                    {participants.length}
                </span>
            </div>

            <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {participants.length === 0 ? (
                    <p className="text-slate-500 text-sm italic">No one has joined yet.</p>
                ) : (
                    participants.map((p) => (
                        <div key={p.id} className="flex items-center gap-3">
                            <div className={clsx(
                                "w-8 h-8 rounded-full flex items-center justify-center text-white font-bold text-sm shadow-sm select-none",
                                getColorClass(p.display_name)
                            )}>
                                {getInitials(p.display_name)}
                            </div>
                            <span className="text-slate-700 font-medium">{p.display_name}</span>
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}
