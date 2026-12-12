import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { startOfMonth } from 'date-fns';
import { Loader2, RotateCcw, WifiOff } from 'lucide-react';
import clsx from 'clsx';
import { ApiError, fetchEventState, joinEvent, submitAvailability } from '../api';
import type { EventState } from '../api';
import CalendarGrid from '../components/CalendarGrid';
import ParticipantList from '../components/ParticipantList';
import HeatmapLegend from '../components/HeatmapLegend';
import DayDetail from '../components/DayDetail';
import BestDays from '../components/BestDays';
import ShareButton from '../components/ShareButton';
import Wordmark from '../components/Wordmark';
import { fromKey, toKey } from '../utils/date';

type LoadError = 'not-found' | 'network' | null;
type LiveStatus = 'connecting' | 'live' | 'reconnecting';

const storageKey = (eventId: string) => `wenfree_participant_${eventId}`;

const readStoredId = (eventId: string | undefined) => {
    if (!eventId) return null;
    try {
        return localStorage.getItem(storageKey(eventId));
    } catch {
        return null;
    }
};

const myDatesFrom = (data: EventState, participantId: string) =>
    data.availability.filter(a => a.participant_id === participantId && a.available).map(a => a.date);

export default function EventView() {
    const { eventId } = useParams<{ eventId: string }>();
    const [state, setState] = useState<EventState | null>(null);
    const [loadError, setLoadError] = useState<LoadError>(null);
    const [live, setLive] = useState<LiveStatus>('connecting');

    const [participantId, setParticipantId] = useState<string | null>(() => readStoredId(eventId));
    const participantRef = useRef(participantId);
    // Server selections are copied into local state once per participant; after
    // that, local edits win until saved so live updates never clobber them.
    const synced = useRef(false);

    const [joinName, setJoinName] = useState('');
    const [isJoining, setIsJoining] = useState(false);
    const [joinError, setJoinError] = useState<string | null>(null);

    const [mySelections, setMySelections] = useState<Set<string>>(new Set());
    const [originalSelections, setOriginalSelections] = useState<Set<string>>(new Set());
    const [isSaving, setIsSaving] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [justSaved, setJustSaved] = useState(false);

    const [month, setMonth] = useState(() => startOfMonth(new Date()));
    const [activeKey, setActiveKey] = useState<string | null>(null);

    const applyState = useCallback((data: EventState) => {
        setState(data);
        setLoadError(null);
        const pid = participantRef.current;
        if (pid && !synced.current && data.participants.some(p => p.id === pid)) {
            synced.current = true;
            const mine = new Set(myDatesFrom(data, pid));
            setOriginalSelections(mine);
            setMySelections(new Set(mine));
        }
    }, []);

    const loadState = useCallback(async () => {
        if (!eventId) return;
        try {
            applyState(await fetchEventState(eventId));
        } catch (e) {
            console.error(e);
            setLoadError(e instanceof ApiError && e.status === 404 ? 'not-found' : 'network');
        }
    }, [eventId, applyState]);

    useEffect(() => {
        if (!eventId) return;
        loadState();

        const es = new EventSource(`/wenfree/api/events/${eventId}/stream`);
        es.onopen = () => setLive('live');
        es.onmessage = (event) => {
            try {
                applyState(JSON.parse(event.data) as EventState);
                setLive('live');
            } catch (err) {
                console.error('Failed to parse SSE data', err);
            }
        };
        es.onerror = (ev) => {
            // The server sends a named "error" event with a body when the event
            // doesn't exist; stop reconnecting in that case.
            if (ev instanceof MessageEvent && ev.data) {
                es.close();
                setLoadError('not-found');
                return;
            }
            setLive('reconnecting');
        };
        return () => es.close();
    }, [eventId, loadState, applyState]);

    useEffect(() => {
        document.title = state?.name ? `${state.name} | wenfree` : 'wenfree';
        return () => { document.title = 'wenfree'; };
    }, [state?.name]);

    // A stored id that the server doesn't know (e.g. the event was reset) means
    // this browser hasn't really joined; show the join form again.
    const me = state?.participants.find(p => p.id === participantId) ?? null;
    const joined = Boolean(me);

    const handleJoin = async (e: React.FormEvent) => {
        e.preventDefault();
        const name = joinName.trim();
        if (!name || !eventId) return;
        setIsJoining(true);
        setJoinError(null);
        try {
            const res = await joinEvent(eventId, name);
            try {
                localStorage.setItem(storageKey(eventId), res.id);
            } catch {
                // private mode: still works for this visit
            }
            participantRef.current = res.id;
            synced.current = false;
            setParticipantId(res.id);
            await loadState();
        } catch (err) {
            console.error(err);
            setJoinError(
                err instanceof ApiError && err.status === 0
                    ? "Couldn't reach the server. Check your connection and try again."
                    : "Couldn't add your name. Try again in a moment."
            );
        } finally {
            setIsJoining(false);
        }
    };

    const setDay = useCallback((key: string, available: boolean) => {
        setJustSaved(false);
        setMySelections(prev => {
            if (prev.has(key) === available) return prev;
            const next = new Set(prev);
            if (available) next.add(key);
            else next.delete(key);
            return next;
        });
    }, []);

    const handleSave = async () => {
        if (!eventId || !participantId) return;
        setIsSaving(true);
        setSaveError(null);

        const updates: { date: string; available: boolean }[] = [];
        mySelections.forEach(date => updates.push({ date, available: true }));
        originalSelections.forEach(date => {
            if (!mySelections.has(date)) updates.push({ date, available: false });
        });

        try {
            await submitAvailability(eventId, participantId, updates);
            setOriginalSelections(new Set(mySelections));
            setJustSaved(true);
            await loadState();
        } catch (e) {
            console.error(e);
            setSaveError("Couldn't save. Your picks are still here; try again.");
        } finally {
            setIsSaving(false);
        }
    };

    const handleUndo = () => {
        setMySelections(new Set(originalSelections));
        setSaveError(null);
    };

    useEffect(() => {
        if (!justSaved) return;
        const t = window.setTimeout(() => setJustSaved(false), 2500);
        return () => window.clearTimeout(t);
    }, [justSaved]);

    // date -> ids of people free that day, with my unsaved picks applied.
    const availabilityMap = useMemo(() => {
        const map: Record<string, string[]> = {};
        if (!state) return map;
        const known = new Set(state.participants.map(p => p.id));
        const add = (date: string, id: string) => {
            const ids = (map[date] ??= []);
            if (!ids.includes(id)) ids.push(id);
        };
        state.availability.forEach(a => {
            if (!a.available || !known.has(a.participant_id)) return;
            if (joined && a.participant_id === participantId) return;
            add(a.date, a.participant_id);
        });
        if (joined && participantId) mySelections.forEach(date => add(date, participantId));
        return map;
    }, [state, mySelections, participantId, joined]);

    const todayKey = toKey(new Date());
    const total = state?.participants.length ?? 0;

    const bestDays = useMemo(() => Object.entries(availabilityMap)
        .filter(([key, ids]) => key >= todayKey && ids.length > 0)
        .map(([key, ids]) => ({ key, count: ids.length }))
        .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key))
        .slice(0, 4), [availabilityMap, todayKey]);

    const dayCounts = useMemo(() => {
        const counts: Record<string, number> = {};
        Object.entries(availabilityMap).forEach(([key, ids]) => {
            if (key < todayKey) return;
            ids.forEach(id => { counts[id] = (counts[id] ?? 0) + 1; });
        });
        return counts;
    }, [availabilityMap, todayKey]);

    const changeCount = useMemo(() => {
        let n = 0;
        mySelections.forEach(d => { if (!originalSelections.has(d)) n++; });
        originalSelections.forEach(d => { if (!mySelections.has(d)) n++; });
        return n;
    }, [mySelections, originalSelections]);
    const hasChanges = changeCount > 0;

    // Warn before leaving with unsaved picks.
    useEffect(() => {
        if (!hasChanges) return;
        const onBeforeUnload = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [hasChanges]);

    const pickDay = useCallback((key: string) => {
        setActiveKey(key);
        setMonth(startOfMonth(fromKey(key)));
    }, []);

    if (loadError && !state) {
        return <StatusScreen kind={loadError} onRetry={loadState} />;
    }

    if (!state) {
        return <LoadingScreen />;
    }

    const shareUrl = window.location.href;
    const showBar = joined && (hasChanges || justSaved || isSaving);

    return (
        <div className={clsx('min-h-dvh', showBar ? 'pb-32' : 'pb-12')}>
            <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
                <Wordmark />
                <div className="hidden sm:block">
                    <ShareButton url={shareUrl} title={state.name} emphasis={joined ? 'primary' : 'secondary'} />
                </div>
            </header>

            <main className="mx-auto max-w-6xl px-4 sm:px-6">
                <div className="mt-6 mb-5 sm:mt-8 sm:mb-7">
                    <h1 className="font-display text-3xl font-extrabold leading-[1.05] tracking-tight text-balance break-words sm:text-5xl">
                        {state.name}
                    </h1>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                        <span className="flex items-center gap-1.5">
                            <span
                                aria-hidden="true"
                                className={clsx(
                                    'h-2 w-2 rounded-full',
                                    live === 'live' ? 'anim-pulse bg-ok' : 'bg-muted'
                                )}
                            />
                            {live === 'live' ? 'Live' : live === 'connecting' ? 'Connecting' : 'Reconnecting'}
                        </span>
                        <span>
                            {total === 0 ? 'No one has joined yet' : `${total} ${total === 1 ? 'person' : 'people'}`}
                        </span>
                    </div>
                    <div className="mt-4 sm:hidden">
                        <ShareButton url={shareUrl} title={state.name} variant="wide" emphasis={joined ? 'primary' : 'secondary'} />
                    </div>
                </div>

                {joined ? (
                    <p className="mb-4 text-sm text-muted">
                        You're marking days as <strong className="font-semibold text-ink">{me?.display_name}</strong>.
                        {' '}Tap every day you're free, then save.
                    </p>
                ) : (
                    <form
                        onSubmit={handleJoin}
                        className="mb-5 rounded-3xl bg-accent p-5 text-accent-ink sm:p-6"
                        aria-labelledby="join-heading"
                    >
                        <h2 id="join-heading" className="font-display text-xl font-bold">Add your name to mark your days</h2>
                        <p className="mt-1 text-sm opacity-90">
                            No account needed. Your name is only shown to people with this link.
                        </p>
                        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                            <label htmlFor="join-name" className="sr-only">Your name</label>
                            <input
                                id="join-name"
                                type="text"
                                placeholder="Your name"
                                autoComplete="given-name"
                                enterKeyHint="go"
                                maxLength={50}
                                value={joinName}
                                onChange={e => setJoinName(e.target.value)}
                                required
                                aria-invalid={joinError ? true : undefined}
                                aria-describedby={joinError ? 'join-error' : undefined}
                                className="min-h-12 flex-1 rounded-2xl border-0 bg-surface px-4 text-base text-ink placeholder:text-muted focus-visible:outline-ink"
                            />
                            <button
                                type="submit"
                                disabled={isJoining || !joinName.trim()}
                                className="inline-flex min-h-12 items-center justify-center gap-2 rounded-2xl bg-ink px-6 font-semibold text-paper transition-opacity hover:opacity-90 disabled:opacity-60"
                            >
                                {isJoining && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
                                {isJoining ? 'Joining' : 'Join'}
                            </button>
                        </div>
                        {joinError && (
                            <p id="join-error" role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                                {joinError}
                            </p>
                        )}
                    </form>
                )}

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_auto_1fr] lg:gap-6">
                    <div className="lg:col-start-2 lg:row-start-1">
                        <BestDays days={bestDays} totalParticipants={total} activeKey={activeKey} onPick={pickDay} />
                    </div>

                    <div className="space-y-3 lg:col-start-1 lg:row-span-3 lg:row-start-1">
                        <CalendarGrid
                            month={month}
                            onMonthChange={setMonth}
                            activeKey={activeKey}
                            onActivate={setActiveKey}
                            mySelections={joined ? mySelections : new Set()}
                            availabilityMap={availabilityMap}
                            totalParticipants={total}
                            canEdit={joined}
                            onSetDay={setDay}
                        />
                        <HeatmapLegend totalParticipants={total} showMine={joined} />
                    </div>

                    <div className="lg:col-start-2 lg:row-start-2">
                        <DayDetail
                            dateKey={activeKey}
                            freeIds={activeKey ? availabilityMap[activeKey] ?? [] : []}
                            participants={state.participants}
                            myId={joined ? participantId : null}
                            isMine={activeKey ? mySelections.has(activeKey) : false}
                            editable={joined && activeKey !== null && activeKey >= todayKey}
                            onToggle={() => activeKey && setDay(activeKey, !mySelections.has(activeKey))}
                        />
                    </div>

                    <div className="lg:col-start-2 lg:row-start-3">
                        <ParticipantList
                            participants={state.participants}
                            dayCounts={dayCounts}
                            myId={joined ? participantId : null}
                        />
                    </div>
                </div>
            </main>

            {showBar && (
                <div className="anim-rise fixed inset-x-0 bottom-0 z-30 border-t border-line bg-surface/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur">
                    <div className="mx-auto flex max-w-6xl items-center gap-3" role="status" aria-live="polite">
                        <p className="min-w-0 flex-1 text-sm">
                            {saveError ? (
                                <span className="text-danger">{saveError}</span>
                            ) : hasChanges ? (
                                <>
                                    <span className="font-semibold">{changeCount} unsaved {changeCount === 1 ? 'change' : 'changes'}</span>
                                    <span className="hidden text-muted sm:inline">. Others see them once you save.</span>
                                </>
                            ) : (
                                <span className="font-semibold text-ok">Saved. Everyone can see your days.</span>
                            )}
                        </p>
                        {hasChanges && (
                            <>
                                <button
                                    type="button"
                                    onClick={handleUndo}
                                    disabled={isSaving}
                                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-muted hover:bg-surface-2 disabled:opacity-50"
                                >
                                    <RotateCcw size={16} aria-hidden="true" />
                                    Undo
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={isSaving}
                                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-paper hover:opacity-90 disabled:opacity-70"
                                >
                                    {isSaving && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                                    {isSaving ? 'Saving' : 'Save'}
                                </button>
                            </>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

function LoadingScreen() {
    return (
        <div className="mx-auto max-w-6xl px-4 pt-4 sm:px-6 sm:pt-6" aria-busy="true">
            <span className="sr-only" role="status">Loading calendar</span>
            <div aria-hidden="true" className="animate-pulse motion-reduce:animate-none">
                <div className="h-7 w-28 rounded-full bg-surface-2" />
                <div className="mt-8 h-10 w-3/4 max-w-md rounded-xl bg-surface-2" />
                <div className="mt-3 h-4 w-40 rounded-full bg-surface-2" />
                <div className="mt-8 rounded-3xl border border-line bg-surface p-3 sm:p-5">
                    <div className="mb-4 h-7 w-40 rounded-lg bg-surface-2" />
                    <div className="grid grid-cols-7 gap-1 sm:gap-1.5">
                        {Array.from({ length: 35 }, (_, i) => (
                            <div key={i} className="h-14 rounded-xl bg-surface-2 sm:h-20 lg:h-24" />
                        ))}
                    </div>
                </div>
            </div>
        </div>
    );
}

function StatusScreen({ kind, onRetry }: { kind: 'not-found' | 'network'; onRetry: () => void }) {
    const notFound = kind === 'not-found';
    return (
        <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-4 sm:pt-6">
            <Wordmark />
            <main className="flex flex-1 flex-col justify-center pb-24">
                {!notFound && <WifiOff size={28} aria-hidden="true" className="mb-4 text-muted" />}
                <h1 className="font-display text-3xl font-extrabold tracking-tight">
                    {notFound ? "This calendar doesn't exist" : "Couldn't load this calendar"}
                </h1>
                <p className="mt-2 text-muted">
                    {notFound
                        ? 'The link may be mistyped or incomplete. Ask whoever sent it for the full link, or start a new one.'
                        : 'Check your connection, then try again.'}
                </p>
                <div className="mt-6 flex flex-wrap gap-2">
                    {!notFound && (
                        <button
                            type="button"
                            onClick={onRetry}
                            className="min-h-11 rounded-full bg-ink px-5 font-semibold text-paper hover:opacity-90"
                        >
                            Try again
                        </button>
                    )}
                    <Link
                        to="/"
                        className={clsx(
                            'inline-flex min-h-11 items-center rounded-full px-5 font-semibold',
                            notFound ? 'bg-ink text-paper hover:opacity-90' : 'border border-line hover:bg-surface-2'
                        )}
                    >
                        Start a new calendar
                    </Link>
                </div>
            </main>
        </div>
    );
}
