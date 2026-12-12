import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Loader2, Star } from 'lucide-react';
import { ApiError, createEvent } from '../api';
import Wordmark from '../components/Wordmark';
import type { HeatLevel } from '../utils/heat';

// A sample fortnight for the hero: how a filled-in calendar reads at a glance.
const SAMPLE: { d: number; level: HeatLevel; count?: string }[] = [
    { d: 8, level: '1', count: '1' }, { d: 9, level: '0' }, { d: 10, level: '2', count: '2' },
    { d: 11, level: '1', count: '1' }, { d: 12, level: '3', count: '3' }, { d: 13, level: 'full', count: '5' },
    { d: 14, level: '4', count: '4' },
    { d: 15, level: '2', count: '2' }, { d: 16, level: '0' }, { d: 17, level: '1', count: '1' },
    { d: 18, level: '0' }, { d: 19, level: '3', count: '3' }, { d: 20, level: '4', count: '4' },
    { d: 21, level: '2', count: '2' },
];

const STEPS = [
    { title: 'Name your plan', body: 'A trip, a dinner, a game night. One line is enough.' },
    { title: 'Send the link', body: 'Drop it in the group chat. No sign-ups or apps.' },
    { title: 'Everyone taps their free days', body: 'The days that work for the most people light up.' },
];

export default function Home() {
    const [eventName, setEventName] = useState('');
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const navigate = useNavigate();

    useEffect(() => {
        document.title = "wenfree: find the day everyone's free";
    }, []);

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        const name = eventName.trim();
        if (!name) return;

        setLoading(true);
        setError(null);
        try {
            const { id } = await createEvent(name);
            navigate(`/event/${id}`);
        } catch (err) {
            console.error(err);
            setError(
                err instanceof ApiError && err.status === 0
                    ? "Couldn't reach the server. Check your connection and try again."
                    : "Couldn't create the calendar. Try again in a moment."
            );
            setLoading(false);
        }
    };

    return (
        <div className="mx-auto flex min-h-dvh max-w-6xl flex-col px-4 pt-4 pb-10 sm:px-6 sm:pt-6">
            <header>
                <Wordmark />
            </header>

            <main className="grid flex-1 items-center gap-10 py-8 sm:py-12 lg:grid-cols-[1.1fr_1fr] lg:gap-16">
                <div className="max-w-xl">
                    <h1 className="font-display text-[2.75rem] font-extrabold leading-[0.95] tracking-tight text-balance sm:text-7xl">
                        When's everyone free?
                    </h1>
                    <p className="mt-4 max-w-md text-lg text-muted">
                        Make a shared calendar, send the link, and see which days work for the whole group.
                    </p>

                    <form onSubmit={handleCreate} className="mt-8" noValidate>
                        <label htmlFor="event-name" className="block font-semibold">
                            What are you planning?
                        </label>
                        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
                            <input
                                id="event-name"
                                type="text"
                                placeholder="Lake weekend, book club, Sam's birthday"
                                maxLength={100}
                                value={eventName}
                                onChange={(e) => setEventName(e.target.value)}
                                enterKeyHint="go"
                                autoComplete="off"
                                aria-invalid={error ? true : undefined}
                                aria-describedby={error ? 'create-error' : undefined}
                                className="min-h-13 flex-1 rounded-2xl border border-line bg-surface px-4 text-base text-ink placeholder:text-muted focus-visible:border-accent"
                            />
                            <button
                                type="submit"
                                disabled={!eventName.trim() || loading}
                                className="inline-flex min-h-13 items-center justify-center gap-2 rounded-2xl bg-accent px-6 font-semibold text-accent-ink transition-[filter,opacity] hover:brightness-110 disabled:opacity-50"
                            >
                                {loading && <Loader2 size={18} className="animate-spin" aria-hidden="true" />}
                                {loading ? 'Creating' : 'Create calendar'}
                            </button>
                        </div>
                        {error && (
                            <p id="create-error" role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
                                {error}
                            </p>
                        )}
                    </form>
                </div>

                <figure aria-hidden="true" className="w-full max-w-md justify-self-center rounded-3xl border border-line bg-surface p-4 sm:p-6 lg:justify-self-end">
                    <div className="mb-3 flex items-baseline justify-between">
                        <span className="font-display text-lg font-bold">Lake weekend</span>
                        <span className="text-sm text-muted">5 people</span>
                    </div>
                    <div className="grid grid-cols-7 gap-1.5">
                        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => (
                            <span key={i} className="text-center text-xs font-semibold text-muted">{d}</span>
                        ))}
                        {SAMPLE.map(({ d, level, count }) => (
                            <span
                                key={d}
                                data-level={level}
                                className={
                                    'heat flex aspect-square flex-col justify-between rounded-xl p-1.5 ' +
                                    (level === '0' ? 'border border-line' : '')
                                }
                            >
                                <span className="font-display text-sm font-semibold leading-none">{d}</span>
                                {count && (
                                    <span className="flex items-center gap-0.5 text-[11px] font-semibold leading-none">
                                        {level === 'full' && <Star size={10} className="fill-current" />}
                                        {count}
                                    </span>
                                )}
                            </span>
                        ))}
                    </div>
                    <figcaption className="mt-4 flex items-center gap-2 text-sm">
                        <span data-level="full" className="heat inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold">
                            <Star size={12} className="fill-current" />
                            Fri 13
                        </span>
                        works for everyone
                    </figcaption>
                </figure>
            </main>

            <section aria-labelledby="how-heading" className="border-t border-line pt-8">
                <h2 id="how-heading" className="sr-only">How it works</h2>
                <ol className="grid gap-6 sm:grid-cols-3">
                    {STEPS.map((s, i) => (
                        <li key={s.title} className="flex gap-3">
                            <span
                                aria-hidden="true"
                                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft font-display font-bold text-accent"
                            >
                                {i + 1}
                            </span>
                            <div>
                                <h3 className="font-semibold">{s.title}</h3>
                                <p className="mt-0.5 text-sm text-muted">{s.body}</p>
                            </div>
                        </li>
                    ))}
                </ol>
            </section>
        </div>
    );
}
