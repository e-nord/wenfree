import React, { useEffect, useState, useMemo } from 'react';
import { useParams } from 'react-router-dom';
import { fetchEventState, joinEvent, submitAvailability } from '../api';
import type { EventState } from '../api';
import CalendarGrid from '../components/CalendarGrid';
import ParticipantList from '../components/ParticipantList';
import HeatmapLegend from '../components/HeatmapLegend';
import { format } from 'date-fns';
import { Loader2, Save, Rocket } from 'lucide-react';

export default function EventView() {
    const { eventId } = useParams<{ eventId: string }>();
    const [state, setState] = useState<EventState | null>(null);
    const [loading, setLoading] = useState(true);

    // Participant State
    const [participantId, setParticipantId] = useState<string | null>(() =>
        localStorage.getItem(`wenfree_participant_${eventId}`)
    );

    const [joinName, setJoinName] = useState('');
    const [isJoining, setIsJoining] = useState(false);

    // Availability State
    const [mySelections, setMySelections] = useState<Set<string>>(new Set());
    const [originalSelections, setOriginalSelections] = useState<Set<string>>(new Set());
    const [isSaving, setIsSaving] = useState(false);

    const loadState = async () => {
        if (!eventId) return;
        try {
            const data = await fetchEventState(eventId);
            setState(data);

            // If we are already a participant, sync our selections
            if (participantId) {
                const myDates = data.availability
                    .filter(a => a.participant_id === participantId && a.available)
                    .map(a => a.date);

                // We only overwrite local if we haven't touched it, or if we want to force sync.
                // For simplicity, we trust local state if it's dirty, otherwise sync.
                // Actually, let's just sync it on first load.
                setOriginalSelections(new Set(myDates));
            }
        } catch (e) {
            console.error(e);
        } finally {
            setLoading(false);
        }
    };

    // Sync mySelections when originalSelections loads the first time
    useEffect(() => {
        if (participantId && mySelections.size === 0 && originalSelections.size > 0) {
            setMySelections(new Set(originalSelections));
        }
    }, [originalSelections, participantId]);

    useEffect(() => {
        if (!eventId) return;

        loadState(); // Initial fetch

        const es = new EventSource(`/wenfree/api/events/${eventId}/stream`);

        es.onmessage = (event) => {
            try {
                const data: EventState = JSON.parse(event.data);
                setState(data);

                if (participantId) {
                    const myDates = data.availability
                        .filter(a => a.participant_id === participantId && a.available)
                        .map(a => a.date);

                    setOriginalSelections(prev => prev.size === 0 ? new Set(myDates) : prev);
                }
            } catch (err) {
                console.error("Failed to parse SSE data", err);
            }
        };

        es.addEventListener('error', (e) => {
            console.error("SSE Error:", e);
        });

        return () => {
            es.close();
        };
    }, [eventId, participantId]);

    const handleJoin = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!joinName.trim() || !eventId) return;
        setIsJoining(true);
        try {
            const res = await joinEvent(eventId, joinName);
            localStorage.setItem(`wenfree_participant_${eventId}`, res.id);
            setParticipantId(res.id);
            await loadState();
        } catch (err) {
            console.error(err);
            alert('Failed to join event.');
        } finally {
            setIsJoining(false);
        }
    };

    const handleToggleDay = (date: Date) => {
        if (!participantId) return; // Can't select if not joined
        const dateStr = format(date, 'yyyy-MM-dd');
        setMySelections(prev => {
            const next = new Set(prev);
            if (next.has(dateStr)) next.delete(dateStr);
            else next.add(dateStr);
            return next;
        });
    };

    const handleSave = async () => {
        if (!eventId || !participantId) return;
        setIsSaving(true);

        // Compute diffs
        const updates: { date: string, available: boolean }[] = [];

        // Add all current selections as true
        mySelections.forEach(date => {
            updates.push({ date, available: true });
        });

        // Which ones were removed?
        originalSelections.forEach(date => {
            if (!mySelections.has(date)) {
                updates.push({ date, available: false });
            }
        });

        try {
            await submitAvailability(eventId, participantId, updates);
            setOriginalSelections(new Set(mySelections));
            await loadState();
        } catch (e) {
            console.error(e);
            alert('Failed to save availability');
        } finally {
            setIsSaving(false);
        }
    };

    // Derived state for the heatmap: date -> list of participant names
    const availabilityMap = useMemo(() => {
        const map: Record<string, string[]> = {};
        if (!state) return map;

        // Map of participant IDs to Names for quick lookup
        const nameLookup = state.participants.reduce((acc, p) => {
            acc[p.id] = p.display_name;
            return acc;
        }, {} as Record<string, string>);

        state.availability.forEach(a => {
            if (a.available) {
                // If it's my own availability, skip it here - we'll add the optimistic version below
                if (a.participant_id === participantId) return;

                const name = nameLookup[a.participant_id] || "Unknown";
                if (!map[a.date]) map[a.date] = [];
                map[a.date].push(name);
            }
        });

        // Add local optimistic selections (current user)
        const myName = participantId ? nameLookup[participantId] : null;
        if (myName) {
            mySelections.forEach(date => {
                if (!map[date]) map[date] = [];
                if (!map[date].includes(myName)) {
                    map[date].push(myName);
                }
            });
        }

        return map;
    }, [state, mySelections, participantId]);

    const hasChanges = mySelections.size !== originalSelections.size ||
        ![...mySelections].every(x => originalSelections.has(x));

    // Update document title based on event name
    useEffect(() => {
        if (state?.name) {
            document.title = `${state.name} | WenFree`;
        } else {
            document.title = 'WenFree';
        }
    }, [state?.name]);

    if (loading && !state) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50">
                <Loader2 className="animate-spin text-brand-500" size={48} />
            </div>
        );
    }

    if (!state) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50">
                <h2 className="text-2xl text-slate-500 font-bold">Event not found</h2>
            </div>
        );
    }

    return (
        <div className="min-h-screen bg-slate-50 relative pb-32">
            {/* Header */}
            <header className="bg-white border-b border-slate-200 sticky top-0 z-30 shadow-sm">
                <div className="max-w-6xl mx-auto px-6 py-4 flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-extrabold text-slate-800 tracking-tight">
                            {state.name}
                        </h1>
                        <p className="text-sm font-medium text-slate-500 mt-1 flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                            Live Updates
                        </p>
                    </div>
                </div>
            </header>

            {/* Main Content */}
            <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 relative">
                <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">

                    <div className="lg:col-span-3">
                        <CalendarGrid
                            mySelections={mySelections}
                            availabilityMap={availabilityMap}
                            maxParticipants={state.participants.length}
                            onToggleDay={handleToggleDay}
                        />
                        <div className="flex justify-between items-center px-2 mt-2">
                            <HeatmapLegend />

                            {hasChanges && (
                                <button
                                    onClick={handleSave}
                                    disabled={isSaving}
                                    className="animate-fade-in flex items-center gap-2 bg-slate-900 hover:bg-slate-800 text-white px-6 py-3 rounded-xl font-bold hover:shadow-lg transition-all active:scale-95 z-40"
                                >
                                    {isSaving ? <Loader2 size={18} className="animate-spin" /> : <Save size={18} />}
                                    Save Availability
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="lg:col-span-1">
                        <ParticipantList participants={state.participants} />
                    </div>

                </div>

                {/* Join Overlay (only visible if not joined) */}
                {!participantId && (
                    <div className="absolute inset-0 z-20 backdrop-blur-sm bg-white/40 flex items-start justify-center pt-[15vh]">
                        <form onSubmit={handleJoin} className="bg-white p-8 rounded-2xl shadow-2xl border border-slate-100 max-w-sm w-full animate-slide-up transform -translate-y-8">
                            <div className="w-16 h-16 bg-brand-100 text-brand-500 rounded-2xl flex items-center justify-center mb-6">
                                <Rocket size={32} />
                            </div>
                            <h2 className="text-2xl font-bold text-slate-800 mb-2">Join the group</h2>
                            <p className="text-slate-500 font-medium mb-6">Enter your name to start picking your available days.</p>

                            <input
                                type="text"
                                placeholder="Your name"
                                maxLength={50}
                                value={joinName}
                                onChange={e => setJoinName(e.target.value)}
                                autoFocus
                                required
                                className="w-full px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-brand-500 focus:border-brand-500 font-medium mb-4"
                            />

                            <button
                                type="submit"
                                disabled={isJoining}
                                className="w-full bg-brand-500 hover:bg-brand-600 text-white font-bold py-3 rounded-xl flex justify-center items-center transition-all shadow-md shadow-brand-500/20 active:scale-95"
                            >
                                {isJoining ? <Loader2 size={20} className="animate-spin" /> : 'Join Event'}
                            </button>
                        </form>
                    </div>
                )}

            </main>
        </div>
    );
}
