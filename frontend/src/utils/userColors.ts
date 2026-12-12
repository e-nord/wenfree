// Avatar fills chosen so white initials stay above 4.5:1 contrast in both themes.
export const AVATAR_COLORS = [
    'bg-blue-700', 'bg-emerald-700', 'bg-violet-700', 'bg-amber-700',
    'bg-rose-700', 'bg-cyan-700', 'bg-indigo-600', 'bg-orange-700'
];

export const getInitials = (name: string) => {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    return parts.map(n => [...n][0]).join('').toUpperCase().slice(0, 2);
};

export const getColorClass = (name: string) => {
    let hash = 0;
    for (let i = 0; i < name.length; i++) {
        hash = name.charCodeAt(i) + ((hash << 5) - hash);
    }
    return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
};
