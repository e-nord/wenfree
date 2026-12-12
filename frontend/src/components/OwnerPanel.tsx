import React, { useId, useState } from 'react';
import { format, parseISO } from 'date-fns';
import { Loader2, Settings2 } from 'lucide-react';
import clsx from 'clsx';
import type { ExpiryDays } from '../api';
import Dialog from './Dialog';
import LinkField from './LinkField';

interface OwnerPanelProps {
    title: string;
    joinsLocked: boolean;
    expiresAt: string | null;
    expiryDays: number | null;
    ownerUrl: string | null;
    onRename: (name: string) => Promise<void>;
    onSetLocked: (locked: boolean) => Promise<void>;
    onSetExpiry: (days: ExpiryDays) => Promise<void>;
    onRotateShare: () => Promise<void>;
    /** Resolves to the new admin link. */
    onRotateOwner: () => Promise<string>;
    onDelete: () => Promise<void>;
}

type Confirm = 'share' | 'owner' | 'delete' | 'admin-link' | null;

const EXPIRY_OPTIONS: { value: string; label: string }[] = [
    { value: '', label: 'Never' },
    { value: '7', label: 'After 7 days' },
    { value: '30', label: 'After 30 days' },
    { value: '90', label: 'After 90 days' },
];

const btn = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-full px-4 text-sm font-semibold transition-colors disabled:opacity-60';
const btnQuiet = `${btn} border border-line bg-surface text-ink hover:bg-surface-2`;
const btnDanger = `${btn} bg-danger text-paper hover:opacity-90`;
const btnPrimary = `${btn} bg-ink text-paper hover:opacity-90`;

/** Organizer tools, shown only to whoever holds the admin link. */
export default function OwnerPanel(props: OwnerPanelProps) {
    const { title, joinsLocked, expiresAt, expiryDays, ownerUrl } = props;
    const [name, setName] = useState(title);
    const [editingName, setEditingName] = useState(false);
    const [busy, setBusy] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [confirm, setConfirm] = useState<Confirm>(null);
    const [newOwnerUrl, setNewOwnerUrl] = useState<string | null>(null);
    const [deleteText, setDeleteText] = useState('');
    const ids = { name: useId(), lock: useId(), expiry: useId() };

    const run = async (what: string, fn: () => Promise<void>, failure: string) => {
        setBusy(what);
        setError(null);
        try {
            await fn();
            return true;
        } catch (e) {
            console.error(e);
            setError(failure);
            return false;
        } finally {
            setBusy(null);
        }
    };

    const rename = async (e: React.FormEvent) => {
        e.preventDefault();
        const trimmed = name.trim();
        if (!trimmed || trimmed === title) {
            setEditingName(false);
            return;
        }
        if (await run('name', () => props.onRename(trimmed), "Couldn't rename. Try again.")) setEditingName(false);
    };

    const closeConfirm = () => {
        setConfirm(null);
        setNewOwnerUrl(null);
        setDeleteText('');
        setError(null);
    };

    return (
        <section aria-labelledby="owner-heading" className="rounded-3xl border border-line bg-surface p-5">
            <h2 id="owner-heading" className="flex items-center gap-2 font-display text-lg font-bold">
                <Settings2 size={18} aria-hidden="true" className="text-accent" />
                Organizer
            </h2>
            <p className="mt-1 text-sm text-muted">Only you see this: you opened the admin link.</p>

            {error && !confirm && (
                <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>
            )}

            {/* Name */}
            <div className="mt-4 border-t border-line pt-4">
                {editingName ? (
                    <form onSubmit={rename}>
                        <label htmlFor={ids.name} className="text-sm font-semibold">Calendar name</label>
                        <input
                            id={ids.name}
                            type="text"
                            value={name}
                            maxLength={100}
                            onChange={e => setName(e.target.value)}
                            className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-surface px-3 text-base focus-visible:border-accent"
                        />
                        <div className="mt-2 flex gap-2">
                            <button type="submit" disabled={busy === 'name' || !name.trim()} className={btnPrimary}>
                                {busy === 'name' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                                Save name
                            </button>
                            <button type="button" onClick={() => { setName(title); setEditingName(false); }} className={btnQuiet}>
                                Cancel
                            </button>
                        </div>
                    </form>
                ) : (
                    <button type="button" onClick={() => { setName(title); setEditingName(true); }} className={btnQuiet}>
                        Rename calendar
                    </button>
                )}
            </div>

            {/* Joining */}
            <div className="mt-4 flex items-center justify-between gap-3 border-t border-line pt-4">
                <div>
                    <span id={ids.lock} className="text-sm font-semibold">New people can join</span>
                    <p className="text-sm text-muted">
                        {joinsLocked ? 'Closed: the invite link only shows the calendar.' : 'Anyone with the invite link can add their name.'}
                    </p>
                </div>
                <button
                    type="button"
                    role="switch"
                    aria-checked={!joinsLocked}
                    aria-labelledby={ids.lock}
                    disabled={busy === 'lock'}
                    onClick={() => run('lock', () => props.onSetLocked(!joinsLocked), "Couldn't change that. Try again.")}
                    className={clsx(
                        'relative inline-flex h-8 w-14 shrink-0 items-center rounded-full transition-colors disabled:opacity-60',
                        joinsLocked ? 'bg-surface-2 ring-1 ring-line' : 'bg-accent'
                    )}
                >
                    <span
                        aria-hidden="true"
                        className={clsx(
                            'inline-block h-6 w-6 rounded-full shadow transition-transform',
                            joinsLocked ? 'translate-x-1 bg-muted' : 'translate-x-7 bg-accent-ink'
                        )}
                    />
                </button>
            </div>

            {/* Link expiry */}
            <div className="mt-4 border-t border-line pt-4">
                <label htmlFor={ids.expiry} className="text-sm font-semibold">Invite link stops working</label>
                <select
                    id={ids.expiry}
                    value={expiryDays ? String(expiryDays) : ''}
                    disabled={busy === 'expiry'}
                    onChange={e => {
                        const v = e.target.value;
                        const days = (v ? Number(v) : null) as ExpiryDays;
                        void run('expiry', () => props.onSetExpiry(days), "Couldn't change the expiry. Try again.");
                    }}
                    className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-surface px-3 text-base"
                >
                    {EXPIRY_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
                <p className="mt-1 text-sm text-muted">
                    {expiresAt
                        ? `Current link works until ${format(parseISO(expiresAt), 'MMMM d, yyyy')}. People who joined keep access.`
                        : 'People who already joined keep access either way.'}
                </p>
            </div>

            {/* Links */}
            <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4">
                <button type="button" onClick={() => setConfirm('share')} className={btnQuiet}>Replace invite link</button>
                <button type="button" onClick={() => setConfirm('admin-link')} className={btnQuiet} disabled={!ownerUrl}>
                    Show admin link
                </button>
            </div>

            {/* Delete */}
            <div className="mt-4 border-t border-line pt-4">
                <button type="button" onClick={() => setConfirm('delete')} className={`${btn} w-full text-danger hover:bg-danger-soft`}>
                    Delete calendar
                </button>
            </div>

            <Dialog open={confirm === 'share'} onClose={closeConfirm} title="Replace the invite link?">
                <p className="mt-2 text-sm text-muted">
                    The current invite link stops working right away. Everyone who already joined keeps access
                    on their devices. Send the new link to anyone who still needs to join.
                </p>
                {error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                    <button type="button" onClick={closeConfirm} className={btnQuiet}>Cancel</button>
                    <button
                        type="button"
                        disabled={busy === 'share'}
                        onClick={async () => {
                            if (await run('share', props.onRotateShare, "Couldn't replace the link. Try again.")) closeConfirm();
                        }}
                        className={btnPrimary}
                    >
                        {busy === 'share' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                        Replace link
                    </button>
                </div>
            </Dialog>

            <Dialog open={confirm === 'admin-link' || confirm === 'owner'} onClose={closeConfirm} title={newOwnerUrl ? 'Your new admin link' : 'Your admin link'}>
                <p className="mt-2 text-sm text-muted">
                    {newOwnerUrl
                        ? 'The old admin link and the old invite link no longer work. Save this one somewhere private.'
                        : 'Open this link to manage the calendar from another device. Keep it private: anyone with it can change or delete the calendar.'}
                </p>
                {(newOwnerUrl ?? ownerUrl) && (
                    <LinkField label="Admin link" url={(newOwnerUrl ?? ownerUrl)!} title={title} copyLabel="Copy admin link" shareText={null} emphasis="primary" />
                )}
                {!newOwnerUrl && (
                    <div className="mt-5 border-t border-line pt-4">
                        <h3 className="text-sm font-semibold">Think someone else has it?</h3>
                        <p className="mt-1 text-sm text-muted">
                            Replace it. Your invite link changes too, so send the new one to anyone who hasn't joined yet.
                        </p>
                        {error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
                        <button
                            type="button"
                            disabled={busy === 'owner'}
                            onClick={() => run('owner', async () => { setNewOwnerUrl(await props.onRotateOwner()); }, "Couldn't replace the admin link. Try again.")}
                            className={`${btnQuiet} mt-3`}
                        >
                            {busy === 'owner' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                            Replace admin link
                        </button>
                    </div>
                )}
                <div className="mt-5 flex justify-end">
                    <button type="button" onClick={closeConfirm} className={btnPrimary}>Done</button>
                </div>
            </Dialog>

            <Dialog open={confirm === 'delete'} onClose={closeConfirm} title="Delete this calendar?">
                <form
                    onSubmit={async e => {
                        e.preventDefault();
                        if (deleteText.trim() !== title.trim()) return;
                        await run('delete', props.onDelete, "Couldn't delete. Try again.");
                    }}
                >
                    <p className="mt-2 text-sm text-muted">
                        Everyone's names and days are deleted for good, and every link to it stops working.
                    </p>
                    <label htmlFor={`${ids.name}-del`} className="mt-4 block text-sm font-semibold">
                        Type <span className="font-mono">{title}</span> to confirm
                    </label>
                    <input
                        id={`${ids.name}-del`}
                        type="text"
                        autoComplete="off"
                        value={deleteText}
                        onChange={e => setDeleteText(e.target.value)}
                        className="mt-1 min-h-11 w-full rounded-2xl border border-line bg-surface px-3 text-base"
                    />
                    {error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
                    <div className="mt-5 flex flex-wrap justify-end gap-2">
                        <button type="button" onClick={closeConfirm} className={btnQuiet}>Cancel</button>
                        <button type="submit" disabled={deleteText.trim() !== title.trim() || busy === 'delete'} className={btnDanger}>
                            {busy === 'delete' && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                            Delete calendar
                        </button>
                    </div>
                </form>
            </Dialog>
        </section>
    );
}
