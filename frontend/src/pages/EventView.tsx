import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { startOfMonth } from 'date-fns';
import { Info, Loader2, Lock, RotateCcw, WifiOff, X } from 'lucide-react';
import clsx from 'clsx';
import {
    ApiError, deleteEvent, fetchEventState, getAdmin, joinEvent, leaveEvent, patchEvent, reissueParticipant,
    removeParticipant, rotateOwner, rotateShare, streamUrl, submitAvailability,
} from '../api';
import type { AdminInfo, EventState, ExpiryDays } from '../api';
import { subscribe } from '../api/stream';
import type { StreamStatus } from '../api/stream';
import {
    absorbFragment, authHeaders, forgetEvent, ownerLink, personalLink, shareLink, updateKeys,
} from '../auth/keys';
import type { EventKeys } from '../auth/keys';
import CalendarGrid from '../components/CalendarGrid';
import PeopleCard, { FocusBanner } from '../components/PeopleCard';
import HeatmapLegend from '../components/HeatmapLegend';
import DayDetail from '../components/DayDetail';
import BestDays from '../components/BestDays';
import ShareCard from '../components/ShareCard';
import PersonalLinkCard from '../components/PersonalLinkCard';
import OwnerPanel from '../components/OwnerPanel';
import ManageParticipantDialog from '../components/ManageParticipantDialog';
import Dialog from '../components/Dialog';
import LinkField from '../components/LinkField';
import Wordmark from '../components/Wordmark';
import { fromKey, toKey } from '../utils/date';

type LoadError = 'not-found' | 'no-keys' | 'network' | null;
type Notice = 'personal-replaced' | 'admin-replaced' | null;

const hasAnyKey = (k: EventKeys) => Boolean(k.share || k.owner || k.participant);
/** Identifies the credentials a response was fetched with. */
const sigOf = (k: EventKeys) => JSON.stringify(authHeaders(k));

const setAddressHash = (hash: string) => {
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, '', pathname + search + hash);
};

/** Read keys from the link's fragment into storage, then tidy the address bar. */
const absorbCurrentFragment = (publicId: string) => {
    const { keys, newHash } = absorbFragment(publicId, window.location.hash);
    if (newHash !== null) setAddressHash(newHash);
    return keys;
};

const myDatesFrom = (data: EventState, participantId: string) =>
    data.availability.filter(a => a.participant_id === participantId && a.available).map(a => a.date);

export default function EventView({ publicId }: { publicId: string }) {
    const navigate = useNavigate();
    const location = useLocation();
    const origin = window.location.origin;

    const [keys, setKeys] = useState<EventKeys>(() => absorbCurrentFragment(publicId));
    const keysRef = useRef(keys);
    const sig = sigOf(keys);

    const [state, setState] = useState<EventState | null>(null);
    const [loadError, setLoadError] = useState<LoadError>(() => (hasAnyKey(keys) ? null : 'no-keys'));
    const [live, setLive] = useState<StreamStatus>('connecting');
    const [streamEpoch, setStreamEpoch] = useState(0);
    const [notice, setNotice] = useState<Notice>(null);
    const [admin, setAdmin] = useState<AdminInfo | null>(null);
    const ownerOpPending = useRef(false);

    // Server selections are copied into local state once per participant; after
    // that, local edits win until saved so live updates never clobber them.
    const syncedFor = useRef<string | null>(null);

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
    // Show only this person's days on the calendar (null: everyone).
    const [focusId, setFocusId] = useState<string | null>(null);

    const [showAdminSave, setShowAdminSave] = useState(
        () => Boolean((location.state as { created?: boolean } | null)?.created) && Boolean(keys.owner)
    );
    const [managing, setManaging] = useState<{ id: string; display_name: string } | null>(null);

    const changeKeys = useCallback((patch: Partial<EventKeys>) => {
        const next = updateKeys(publicId, patch);
        keysRef.current = next;
        setKeys(next);
        return next;
    }, [publicId]);

    const applyState = useCallback((data: EventState, used: EventKeys) => {
        setState(data);
        setLoadError(null);
        if (data.name !== keysRef.current.name) updateKeys(publicId, { name: data.name });
        if (used.participant && !data.me && used.participant === keysRef.current.participant) {
            // Removed by the organizer, or they made a new personal link.
            changeKeys({ participant: undefined });
            setNotice('personal-replaced');
        }
        const me = data.me;
        if (me && syncedFor.current !== me.id) {
            syncedFor.current = me.id;
            const mine = new Set(myDatesFrom(data, me.id));
            setOriginalSelections(mine);
            setMySelections(new Set(mine));
        }
    }, [publicId, changeKeys]);

    /** Fetch state with the current keys. Resolves true if access still works. */
    const loadState = useCallback(async (): Promise<boolean> => {
        const used = keysRef.current;
        if (!hasAnyKey(used)) {
            setState(null);
            setLoadError('no-keys');
            return false;
        }
        const stale = () => sigOf(keysRef.current) !== sigOf(used);
        try {
            const data = await fetchEventState(publicId, used);
            if (!stale()) applyState(data, used);
            return true;
        } catch (e) {
            if (stale()) return false;
            if (e instanceof ApiError && e.status === 404) {
                // An admin key replaced on another device hides a still-valid
                // invite or personal key (the owner key is sent in its place).
                if (used.owner && (used.share || used.participant)) {
                    const fallback = { ...used, owner: undefined };
                    try {
                        const data = await fetchEventState(publicId, fallback);
                        if (stale()) return false;
                        changeKeys({ owner: undefined });
                        setNotice('admin-replaced');
                        applyState(data, fallback);
                        return true;
                    } catch {
                        // fall through: nothing works
                    }
                }
                setState(null);
                setLoadError('not-found');
            } else {
                console.error(e);
                setLoadError('network');
            }
            return false;
        }
    }, [publicId, applyState, changeKeys]);

    // Initial load (the stream also sends state, but this reports errors).
    useEffect(() => {
        if (hasAnyKey(keysRef.current)) void loadState();
    }, [loadState]);

    // A pasted link for the same event changes only the fragment.
    useEffect(() => {
        const onHash = () => {
            const next = absorbCurrentFragment(publicId);
            keysRef.current = next;
            setKeys(next);
            setLoadError(hasAnyKey(next) ? null : 'no-keys');
        };
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, [publicId]);

    // Live updates, with whatever keys we hold now. Resubscribes when they change.
    useEffect(() => {
        const used = keysRef.current;
        if (!hasAnyKey(used)) return;
        return subscribe({
            url: streamUrl(publicId),
            headers: () => authHeaders(used),
            onState: data => {
                try {
                    applyState(JSON.parse(data) as EventState, used);
                } catch (err) {
                    console.error('Failed to parse stream data', err);
                }
            },
            onRevoked: () => {
                // Our own admin-link rotation revokes this stream; the new keys
                // resubscribe on their own.
                if (ownerOpPending.current) return;
                // Still allowed with what's left (e.g. a participant key after
                // the invite link changed)? Then listen again; otherwise the
                // "link replaced" screen shows and we stop.
                void loadState().then(ok => { if (ok) setStreamEpoch(n => n + 1); });
            },
            onStatus: setLive,
        });
    }, [publicId, sig, streamEpoch, applyState, loadState]);

    useEffect(() => {
        document.title = state?.name ? `${state.name} | wenfree` : 'wenfree';
        return () => { document.title = 'wenfree'; };
    }, [state?.name]);

    const roles = useMemo(() => new Set(state?.roles ?? []), [state?.roles]);
    const isOwner = roles.has('owner');
    const isViewer = roles.has('viewer');

    // Organizer settings and the current invite link (derived on the server).
    useEffect(() => {
        if (!isOwner) return;
        let cancelled = false;
        const used = keysRef.current;
        getAdmin(publicId, used).then(info => {
            if (cancelled || sigOf(keysRef.current) !== sigOf(used)) return;
            setAdmin(info);
            if (info.share_key !== keysRef.current.share) changeKeys({ share: info.share_key });
            if (!window.location.hash) setAddressHash(`#s=${info.share_key}`);
        }).catch(err => console.error(err));
        return () => { cancelled = true; };
    }, [isOwner, publicId, sig, changeKeys]);

    const me = state?.me ?? null;
    const joined = Boolean(me);
    const participantId = me?.id ?? null;

    const handleJoin = async (e: React.FormEvent) => {
        e.preventDefault();
        const name = joinName.trim();
        if (!name) return;
        setIsJoining(true);
        setJoinError(null);
        try {
            const res = await joinEvent(publicId, keysRef.current, name);
            syncedFor.current = null;
            setNotice(null);
            changeKeys({ participant: res.participant_key });
            await loadState();
        } catch (err) {
            console.error(err);
            const detail = err instanceof ApiError ? err.detail : null;
            const status = err instanceof ApiError ? err.status : -1;
            setJoinError(
                status === 0 ? "Couldn't reach the server. Check your connection and try again."
                    : detail === 'joins_locked' ? 'The organizer has closed this calendar to new people.'
                        : detail === 'event_full' ? 'This calendar is full.'
                            : status === 429 ? 'Too many tries from your network. Wait a few minutes and try again.'
                                : status === 404 ? 'This invite link stopped working. Ask the organizer for a new one.'
                                    : "Couldn't add your name. Try again in a moment."
            );
            if (status === 404 || detail === 'joins_locked') void loadState();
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
        if (!participantId) return;
        setIsSaving(true);
        setSaveError(null);

        // Only what changed: untouched past days are left alone.
        const updates: { date: string; available: boolean }[] = [];
        mySelections.forEach(date => { if (!originalSelections.has(date)) updates.push({ date, available: true }); });
        originalSelections.forEach(date => { if (!mySelections.has(date)) updates.push({ date, available: false }); });

        try {
            await submitAvailability(publicId, keysRef.current, updates);
            setOriginalSelections(new Set(mySelections));
            setJustSaved(true);
            await loadState();
        } catch (e) {
            console.error(e);
            const detail = e instanceof ApiError ? e.detail : null;
            const status = e instanceof ApiError ? e.status : -1;
            setSaveError(
                detail === 'date_out_of_range' ? 'Some days are too far away to mark. Pick days within the next two years.'
                    : detail === 'too_many_days' ? "That's more days than one person can mark. Unmark a few and save again."
                        : status === 429 ? 'Saving too often. Wait a moment, then save again.'
                            : "Couldn't save. Your picks are still here; try again."
            );
            if (status === 404) void loadState();
        } finally {
            setIsSaving(false);
        }
    };

    const handleUndo = () => {
        setMySelections(new Set(originalSelections));
        setSaveError(null);
    };

    const handleLeave = async () => {
        await leaveEvent(publicId, keysRef.current);
        syncedFor.current = null;
        setMySelections(new Set());
        setOriginalSelections(new Set());
        changeKeys({ participant: undefined });
        await loadState();
    };

    // --- Organizer actions ---

    const rename = async (name: string) => setAdmin(await patchEvent(publicId, keysRef.current, { name }));
    const setLocked = async (joins_locked: boolean) => setAdmin(await patchEvent(publicId, keysRef.current, { joins_locked }));
    const setExpiry = async (days: ExpiryDays) =>
        setAdmin(await patchEvent(publicId, keysRef.current, { share_expires_in_days: days }));

    const handleRotateShare = async () => {
        const res = await rotateShare(publicId, keysRef.current);
        changeKeys({ share: res.share_key });
        setAdmin(a => (a ? { ...a, share_key: res.share_key, share_expires_at: res.share_expires_at } : a));
        setAddressHash(`#s=${res.share_key}`);
    };

    const handleRotateOwner = async () => {
        ownerOpPending.current = true;
        try {
            const res = await rotateOwner(publicId, keysRef.current);
            changeKeys({ owner: res.owner_key, share: res.share_key });
            setAdmin(a => (a ? { ...a, share_key: res.share_key } : a));
            setAddressHash(`#s=${res.share_key}`);
            return ownerLink(origin, publicId, res.owner_key);
        } finally {
            ownerOpPending.current = false;
            setStreamEpoch(n => n + 1);
        }
    };

    const handleDelete = async () => {
        const name = state?.name ?? '';
        await deleteEvent(publicId, keysRef.current);
        forgetEvent(publicId);
        navigate('/', { replace: true, state: { deleted: name } });
    };

    const handleReissue = async (id: string) => {
        const res = await reissueParticipant(publicId, keysRef.current, id);
        if (id === participantId) changeKeys({ participant: res.participant_key });
        return personalLink(origin, publicId, res.participant_key);
    };

    const handleRemove = async (id: string) => {
        await removeParticipant(publicId, keysRef.current, id);
    };

    const handleForget = () => {
        forgetEvent(publicId);
        navigate('/', { replace: true });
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

    const focusPerson = state?.participants.find(p => p.id === focusId) ?? null;
    const calendarMap = useMemo(() => {
        if (!focusPerson) return availabilityMap;
        const map: Record<string, string[]> = {};
        Object.entries(availabilityMap).forEach(([key, ids]) => {
            if (ids.includes(focusPerson.id)) map[key] = [focusPerson.id];
        });
        return map;
    }, [availabilityMap, focusPerson]);

    const pickDay = useCallback((key: string) => {
        setActiveKey(key);
        setMonth(startOfMonth(fromKey(key)));
    }, []);

    if (loadError && !state) {
        return <StatusScreen kind={loadError} onRetry={loadState} onForget={handleForget} />;
    }

    if (!state) {
        return <LoadingScreen />;
    }

    const shareKey = isOwner ? (admin?.share_key ?? keys.share) : isViewer ? keys.share : undefined;
    const shareUrl = shareKey ? shareLink(origin, publicId, shareKey) : null;
    const staleShare = !shareUrl && Boolean(keys.share);
    const ownerUrl = keys.owner ? ownerLink(origin, publicId, keys.owner) : null;
    const canJoin = !joined && (isOwner || (isViewer && !state.joins_locked));
    // Looking at someone else's days is read-only; your own picks stay editable.
    const editingHere = joined && (!focusPerson || focusPerson.id === participantId);
    const showBar = joined && (hasChanges || justSaved || isSaving);

    return (
        <div className={clsx('min-h-dvh', showBar ? 'pb-32' : 'pb-12')}>
            <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pt-4 sm:px-6 sm:pt-6">
                <Wordmark />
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
                        {isOwner && <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent">Organizer</span>}
                    </div>
                </div>

                {notice && (
                    <div role="status" className="mb-4 flex items-start gap-2 rounded-2xl border border-line bg-surface px-4 py-3 text-sm">
                        <Info size={18} aria-hidden="true" className="mt-0.5 shrink-0 text-accent" />
                        <p className="flex-1">
                            {notice === 'personal-replaced'
                                ? 'Your personal link stopped working: the organizer removed you or made you a new link. Add your name again, or ask them for your new link.'
                                : 'Your admin link was replaced, maybe on another device, so this browser can no longer manage the calendar.'}
                        </p>
                        <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="-my-2 -mr-2 inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-muted hover:bg-surface-2">
                            <X size={16} aria-hidden="true" />
                        </button>
                    </div>
                )}

                {joined ? (
                    <p className="mb-4 text-sm text-muted">
                        You're marking days as <strong className="font-semibold text-ink">{me?.display_name}</strong>.
                        {' '}Tap every day you're free, then save.
                    </p>
                ) : canJoin ? (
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
                ) : (
                    <div className="mb-5 flex items-start gap-3 rounded-3xl border border-line bg-surface p-5">
                        <Lock size={20} aria-hidden="true" className="mt-0.5 shrink-0 text-muted" />
                        <div>
                            <h2 className="font-display text-lg font-bold">Joining is closed</h2>
                            <p className="mt-1 text-sm text-muted">
                                The organizer has stopped new people from adding their name. You can still see who's free.
                            </p>
                        </div>
                    </div>
                )}

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:grid-rows-[auto_auto_1fr] lg:gap-6">
                    <div className="lg:col-start-2 lg:row-start-1">
                        <BestDays days={bestDays} totalParticipants={total} activeKey={activeKey} onPick={pickDay} />
                    </div>

                    <div className="space-y-3 lg:col-start-1 lg:row-span-3 lg:row-start-1">
                        <PeopleCard
                            participants={state.participants}
                            dayCounts={dayCounts}
                            focusId={focusId}
                            myId={joined ? participantId : null}
                            onFocus={setFocusId}
                        />
                        <CalendarGrid
                            month={month}
                            onMonthChange={setMonth}
                            activeKey={activeKey}
                            onActivate={setActiveKey}
                            mySelections={editingHere ? mySelections : new Set()}
                            availabilityMap={calendarMap}
                            totalParticipants={total}
                            canEdit={editingHere}
                            onSetDay={setDay}
                            focusName={focusPerson ? focusPerson.display_name : null}
                            toolbar={focusPerson ? (
                                <FocusBanner
                                    person={focusPerson}
                                    myId={joined ? participantId : null}
                                    count={dayCounts[focusPerson.id] ?? 0}
                                    onClear={() => setFocusId(null)}
                                    onManage={isOwner ? setManaging : undefined}
                                />
                            ) : undefined}
                        />
                        <HeatmapLegend
                            totalParticipants={total}
                            showMine={editingHere}
                            focusLabel={!focusPerson ? null : focusPerson.id === participantId ? "You're free" : `${focusPerson.display_name} is free`}
                        />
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

                    <div className="space-y-4 lg:col-start-2 lg:row-start-3 lg:space-y-6">
                        <ShareCard
                            title={state.name}
                            shareUrl={shareUrl}
                            stale={staleShare}
                            joinsLocked={state.joins_locked}
                            expiresAt={state.share_expires_at}
                        />
                        {joined && keys.participant && me && (
                            <PersonalLinkCard
                                name={me.display_name}
                                url={personalLink(origin, publicId, keys.participant)}
                                title={state.name}
                                onLeave={handleLeave}
                            />
                        )}
                        {isOwner && (
                            <OwnerPanel
                                key={state.name}
                                title={state.name}
                                joinsLocked={state.joins_locked}
                                expiresAt={state.share_expires_at}
                                expiryDays={admin?.share_expires_in_days ?? null}
                                ownerUrl={ownerUrl}
                                onRename={rename}
                                onSetLocked={setLocked}
                                onSetExpiry={setExpiry}
                                onRotateShare={handleRotateShare}
                                onRotateOwner={handleRotateOwner}
                                onDelete={handleDelete}
                            />
                        )}
                    </div>
                </div>
            </main>

            <ManageParticipantDialog
                person={managing}
                title={state.name}
                onClose={() => setManaging(null)}
                onReissue={handleReissue}
                onRemove={handleRemove}
            />

            <Dialog
                open={showAdminSave && Boolean(ownerUrl)}
                onClose={() => {
                    setShowAdminSave(false);
                    navigate({ hash: window.location.hash }, { replace: true, state: null });
                }}
                title="Save your admin link"
            >
                <p className="mt-2 text-sm text-muted">
                    This browser remembers it, but to manage the calendar from another device (rename it, close
                    joining, replace links, delete it) you need this link. Keep it somewhere private, like a note to
                    yourself. Send the group the invite link instead.
                </p>
                {ownerUrl && (
                    <LinkField label="Admin link" url={ownerUrl} title={state.name} copyLabel="Copy admin link" shareText={null} emphasis="primary" />
                )}
                <div className="mt-5 flex justify-end">
                    <button
                        type="button"
                        onClick={() => {
                            setShowAdminSave(false);
                            navigate({ hash: window.location.hash }, { replace: true, state: null });
                        }}
                        className="min-h-11 rounded-full bg-ink px-5 font-semibold text-paper hover:opacity-90"
                    >
                        I've saved it
                    </button>
                </div>
            </Dialog>

            {showBar && (
                <div
                    className={clsx(
                        'anim-rise fixed inset-x-0 bottom-0 z-30 border-t px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur transition-colors',
                        hasChanges ? 'border-accent bg-accent-soft/95' : 'border-line bg-surface/95'
                    )}
                >
                    <div className="mx-auto flex max-w-6xl items-center gap-3" role="status" aria-live="polite">
                        <p className="min-w-0 flex-1 text-sm">
                            {saveError ? (
                                <span className="text-danger">{saveError}</span>
                            ) : hasChanges ? (
                                <>
                                    <span aria-hidden="true" className="anim-pulse mr-2 inline-block h-2 w-2 rounded-full bg-accent align-middle" />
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
                                    className="inline-flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold text-muted hover:bg-accent/10 disabled:opacity-50"
                                >
                                    <RotateCcw size={16} aria-hidden="true" />
                                    Undo
                                </button>
                                <button
                                    type="button"
                                    onClick={handleSave}
                                    disabled={isSaving}
                                    className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-5 text-sm font-semibold text-accent-ink hover:opacity-90 disabled:opacity-70"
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

const STATUS_COPY: Record<'not-found' | 'no-keys' | 'network', { title: string; body: string }> = {
    'not-found': {
        title: 'This link is invalid or has been replaced',
        body: 'The organizer may have replaced the link, closed it, or deleted the calendar. Ask them for a new one.',
    },
    'no-keys': {
        title: 'This link is incomplete',
        body: 'Calendar links end with a code after a # sign. Ask whoever sent it for the full link, or start a new calendar.',
    },
    network: {
        title: "Couldn't load this calendar",
        body: 'Check your connection, then try again.',
    },
};

function StatusScreen({ kind, onRetry, onForget }: { kind: 'not-found' | 'no-keys' | 'network'; onRetry: () => void; onForget: () => void }) {
    const copy = STATUS_COPY[kind];
    return (
        <div className="mx-auto flex min-h-dvh max-w-md flex-col px-4 pt-4 sm:pt-6">
            <Wordmark />
            <main className="flex flex-1 flex-col justify-center pb-24">
                {kind === 'network' && <WifiOff size={28} aria-hidden="true" className="mb-4 text-muted" />}
                <h1 className="font-display text-3xl font-extrabold tracking-tight">{copy.title}</h1>
                <p className="mt-2 text-muted">{copy.body}</p>
                <div className="mt-6 flex flex-wrap gap-2">
                    {kind === 'network' && (
                        <button
                            type="button"
                            onClick={onRetry}
                            className="min-h-11 rounded-full bg-ink px-5 font-semibold text-paper hover:opacity-90"
                        >
                            Try again
                        </button>
                    )}
                    {kind === 'not-found' && (
                        <button
                            type="button"
                            onClick={onForget}
                            className="min-h-11 rounded-full border border-line px-5 font-semibold hover:bg-surface-2"
                        >
                            Forget this calendar
                        </button>
                    )}
                    <Link
                        to="/"
                        className={clsx(
                            'inline-flex min-h-11 items-center rounded-full px-5 font-semibold',
                            kind !== 'network' ? 'bg-ink text-paper hover:opacity-90' : 'border border-line hover:bg-surface-2'
                        )}
                    >
                        Start a new calendar
                    </Link>
                </div>
            </main>
        </div>
    );
}
