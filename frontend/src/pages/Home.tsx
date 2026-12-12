import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createEvent } from '../api';
import { CalendarDays, ArrowRight, Sparkles } from 'lucide-react';

export default function Home() {
    const [eventName, setEventName] = useState('');
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();

    const handleCreate = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!eventName.trim()) return;

        setLoading(true);
        try {
            const { id } = await createEvent(eventName);
            navigate(`/event/${id}`);
        } catch (err) {
            console.error(err);
            alert('Failed to create event. Is the backend running?');
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 relative overflow-hidden">
            {/* Decorative background elements */}
            <div className="absolute top-[-10%] left-[-10%] w-[40%] h-[40%] bg-brand-200 rounded-full mix-blend-multiply filter blur-3xl opacity-50 animate-fade-in" />
            <div className="absolute bottom-[-10%] right-[-10%] w-[40%] h-[40%] bg-brand-300 rounded-full mix-blend-multiply filter blur-3xl opacity-50 animate-fade-in" />
            <div className="absolute top-[20%] right-[10%] w-[30%] h-[30%] bg-slate-200 rounded-full mix-blend-multiply filter blur-3xl opacity-70 animate-fade-in" />

            <main className="relative z-10 max-w-lg w-full">
                <div className="glass-panel p-10 animate-slide-up flex flex-col items-center text-center space-y-8">

                    <div className="flex items-center justify-center w-20 h-20 rounded-2xl bg-gradient-to-tr from-brand-400 to-brand-600 shadow-lg shadow-brand-500/30 text-white mb-2">
                        <CalendarDays size={40} strokeWidth={1.5} />
                    </div>

                    <div className="space-y-3">
                        <h1 className="text-4xl font-extrabold text-slate-800 tracking-tight">
                            Let's find the time.
                        </h1>
                        <p className="text-slate-500 text-lg font-medium max-w-[280px] mx-auto leading-relaxed">
                            No signups. No friction. Just a clean calendar to coordinate with your group.
                        </p>
                    </div>

                    <form onSubmit={handleCreate} className="w-full space-y-4 pt-4">
                        <div className="relative group">
                            <input
                                type="text"
                                placeholder="What's the occasion?"
                                maxLength={100}
                                value={eventName}
                                onChange={(e) => setEventName(e.target.value)}
                                autoFocus
                                className="w-full px-6 py-4 bg-white/50 border-2 border-white focus:border-brand-400 rounded-2xl outline-none transition-all text-slate-700 text-lg font-medium placeholder:text-slate-400 focus:bg-white shadow-inner"
                            />
                            <Sparkles className="absolute right-5 top-1/2 -translate-y-1/2 text-brand-400 opacity-0 group-focus-within:opacity-100 transition-opacity" size={20} />
                        </div>

                        <button
                            type="submit"
                            disabled={!eventName.trim() || loading}
                            className="w-full group relative flex items-center justify-center gap-2 px-6 py-4 bg-slate-850 hover:bg-slate-900 text-white rounded-2xl font-semibold text-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed overflow-hidden"
                        >
                            <div className="absolute inset-0 w-full h-full bg-gradient-to-r from-transparent via-white/10 to-transparent -translate-x-full group-hover:translate-x-full duration-1000 ease-in-out" />
                            <span>{loading ? 'Creating...' : 'Create Event'}</span>
                            {!loading && <ArrowRight size={20} className="group-hover:translate-x-1 transition-transform" />}
                        </button>
                    </form>

                </div>
            </main>
        </div>
    );
}
